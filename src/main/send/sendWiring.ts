// The ONE guarded send core of the app (ruling R25) and main's adapter in front of it (spec
// 2026-12-21 scripted sessions). Every caller shares this instance, so its per-terminal in-flight
// entry stops two sends into one pty: the sessions MCP server's `send_to_session`
// (`sessionsMcp.ts`) and the API's `sessions.send` (`ApiContext.sendToSession`) by session id, and
// the paired phone by terminal id (`sendFromPhone`, ADR 0006: any card, after the room check of
// `roomCheck.ts`). `index.ts` builds it once and calls `dispose` on quit. It also builds the
// phone's Stop (`stopFromPhone`, `stopTurn.ts`) on the same card, screen and terminals.
//
// For `sendToSession` the adapter turns the caller's session id into the terminal it runs in (the
// hub's binding; an id with none is `session_not_found`). The core then works by terminal id, so a
// send in flight keeps its terminal across a `/clear`: `card()` reads the card the terminal is
// bound to NOW.
// `scripted` is the card's optional flag mapped with `=== true` (absent = off, ruling R1). The
// claude version is the one installed binary's, the answer the launch gate already read
// (`createVersionReads`, ruling R3), read again on a timer once it is `SEND_VERSION_TTL_MS` old.
// Screen reads flush the terminal's mirror first (`terminalManager.readScreen`); the send's writes go
// past the operator-input observer (`terminalManager.writeSend`), Stop's Esc goes through it
// (`terminalManager.input`, as `phone`). Every getter is read at the call, so this
// is built before the hub and the terminal manager exist.
import type { SessionHub } from '../hub/sessionHub'
import { parseClaudeVersion } from '../pty/claudeVersion'
import type { OperatorInput } from '../pty/operatorInput'
import type { TerminalManager } from '../pty/terminalManager'
import {
  createGuardedSend,
  type GuardedSendCard,
  type GuardedSendDeps,
  type SendResult,
  type SendToSession
} from './guardedSend'
import { fitsOnScreen } from './roomCheck'
import type { ScreenRead } from './screenRead'
import { createStopTurn, type StopResult } from './stopTurn'

/** How long a send trusts the installed claude's version before it reads it again (claude
 *  auto-updates under a running app). Not in `constants.ts`: those are the spec's values. */
export const SEND_VERSION_TTL_MS = 10 * 60_000

type SendTerminals = Pick<TerminalManager, 'readScreen' | 'writeSend'>
/** Stop writes its Esc down the operator's input path. */
type StopTerminals = SendTerminals & Pick<TerminalManager, 'input'>

export interface SendWiringDeps {
  /** The hub, or null before app-ready and under SMOKE (every send is then `session_not_found`). */
  hub: () => Pick<
    SessionHub,
    'terminalIdFor' | 'sessionIdForTerminal' | 'getSession' | 'questionOpenFor'
  > | null
  /** The terminal manager, or null before app-ready (a read is then null, a write false). */
  terminals: () => SendTerminals | null
  operatorInput: Pick<OperatorInput, 'lastWriteAt' | 'writesSince'>
  /** The run's `claude --version` reads (`createVersionReads`): `last` is the launch gate's answer
   *  (undefined before any read: then `read` runs it once); `readAsync` is the non-blocking probe
   *  the refresh uses. Without `readAsync` the answer is never refreshed. */
  version: {
    last: () => string | null | undefined
    read: () => string | null
    readAsync?: () => Promise<string | null>
  }
  timers: Pick<GuardedSendDeps, 'now' | 'setTimeout' | 'clearTimeout'>
  /** Code-only log sink. */
  log: (line: string) => void
}

/** What Stop needs on top: a wiring whose terminals have no `input` hands out no Stop. */
export interface PhoneWiringDeps extends SendWiringDeps {
  terminals: () => StopTerminals | null
}

/** The phone's answer: the core's, plus the refusal only the phone can get. */
export type PhoneSendResult = SendResult | { ok: false; code: 'input_no_room' }

export interface SendWiring {
  /** Session id → terminal → the one core. */
  sendToSession: SendToSession
  /** The phone's door: a text the screen has no room for is `input_no_room` and nothing is
   *  written; else the one core, through its `operator` door. */
  sendFromPhone(terminalId: string, text: string): Promise<PhoneSendResult>
  /** App quit: every send in flight settles `session_not_live`; no more writes. */
  dispose(): void
}

export interface PhoneWiring extends SendWiring {
  /** The phone's Stop: one guarded Esc into a `Working` card's terminal (`stopTurn.ts`). */
  stopFromPhone(terminalId: string): Promise<StopResult>
}

/** The core's clock on Node's own timers. A handle is cleared only when it is one this made, so
 *  the core's opaque handle needs no cast. */
export function realSendTimers(): SendWiringDeps['timers'] {
  const live = new Set<ReturnType<typeof setTimeout>>()
  return {
    now: () => Date.now(),
    setTimeout: (fn, ms) => {
      const handle = setTimeout(() => {
        live.delete(handle)
        fn()
      }, ms)
      live.add(handle)
      return handle
    },
    clearTimeout: (handle) => {
      for (const own of live) {
        if (own !== handle) continue
        clearTimeout(own)
        live.delete(own)
      }
    }
  }
}

export function createSendWiring(deps: PhoneWiringDeps): PhoneWiring
export function createSendWiring(deps: SendWiringDeps): SendWiring
export function createSendWiring(
  deps: Omit<SendWiringDeps, 'terminals'> & {
    terminals: () => (SendTerminals & Partial<StopTerminals>) | null
  }
): PhoneWiring {
  function card(terminalId: string): GuardedSendCard | null {
    const hub = deps.hub()
    const sessionId = hub?.sessionIdForTerminal(terminalId) ?? null
    if (hub === null || sessionId === null) return null
    const session = hub.getSession(sessionId)
    if (session === undefined) return null
    return {
      scripted: session.scripted === true,
      status: session.status,
      questionOpen: hub.questionOpenFor(sessionId)
    }
  }

  /** When this wiring last saw the version answered: a read it ran or a refresh that answered.
   *  The launch gate's answer has no known age, so the first send that uses it starts a refresh
   *  at once (and stamps this, so a later send waits for that refresh, not the time limit). */
  let versionSeenAt: number | null = null
  /** A refresh is scheduled or its probe is still running: at most one at a time. */
  let versionRefreshing = false
  /** The scheduled refresh's timer, until it fires; `dispose` clears it. */
  let refreshTimer: unknown = null
  let disposed = false

  /** At the first send, then `SEND_VERSION_TTL_MS` after the last refresh answered, read the
   *  version again through the non-blocking probe (`readAsync`), started on a timer off the
   *  send's call; no send waits for it. Until it
   *  answers sends use the last answer: one more send on the old binary is guarded like any
   *  other (Enter only on the exact text), where a refusal would be `claude_untested`, which
   *  tells the caller not to retry. */
  function refreshVersionIfStale(now: number): void {
    // First sight is stale: the launch gate keeps an OK answer for the run, so it may be days old.
    const firstSight = versionSeenAt === null
    if (versionSeenAt === null) versionSeenAt = now
    const readAsync = deps.version.readAsync
    if (readAsync === undefined || versionRefreshing) return
    if (!firstSight && now - versionSeenAt < SEND_VERSION_TTL_MS) return
    versionRefreshing = true
    refreshTimer = deps.timers.setTimeout(() => {
      refreshTimer = null
      if (disposed) return
      const answered = (): void => {
        versionSeenAt = deps.timers.now()
        versionRefreshing = false
      }
      readAsync().then(answered, () => {
        deps.log('[claude-watcher][send] code=send_version_read_failed')
        answered()
      })
    }, 0)
  }

  function claudeVersion(): { major: number; minor: number } | null {
    // `null` is an answer (unreadable): only "never read" runs the blocking probe.
    const last = deps.version.last()
    if (last === undefined) versionSeenAt = deps.timers.now()
    else refreshVersionIfStale(deps.timers.now())
    const raw = last === undefined ? deps.version.read() : last
    return raw === null ? null : parseClaudeVersion(raw)
  }

  function readScreen(terminalId: string, cb: (screen: ScreenRead | null) => void): void {
    const terminals = deps.terminals()
    if (terminals === null) cb(null)
    else terminals.readScreen(terminalId, cb)
  }

  const core = createGuardedSend({
    card,
    claudeVersion,
    readScreen,
    lastOperatorWriteAt: (terminalId) => deps.operatorInput.lastWriteAt(terminalId),
    operatorWritesSince: (terminalId, t) => deps.operatorInput.writesSince(terminalId, t),
    write: (terminalId, data) => deps.terminals()?.writeSend(terminalId, data) ?? false,
    ...deps.timers,
    log: deps.log
  })

  const turn = createStopTurn({
    card,
    readScreen,
    lastOperatorWriteAt: (terminalId) => deps.operatorInput.lastWriteAt(terminalId),
    input: (terminalId, data) => {
      const terminals = deps.terminals()
      if (terminals === null) return false
      // The overloads hand out Stop only with `input`: without it this is a bug, never an answer.
      if (terminals.input === undefined) throw new Error('send wiring: no input')
      return terminals.input(terminalId, data, 'phone')
    },
    now: deps.timers.now,
    log: deps.log
  })

  /** False only when the screen says `text` will not fit. A read that fails is true: the core
   *  reads again and refuses on its own. */
  async function hasRoom(terminalId: string, text: string): Promise<boolean> {
    try {
      // No card, no box to measure: the core refuses it, and logs no id.
      if (card(terminalId) === null) return true
      const screen = await new Promise<ScreenRead | null>((resolve) =>
        readScreen(terminalId, resolve)
      )
      return screen === null || fitsOnScreen(screen, text)
    } catch {
      deps.log(`[claude-watcher][send] code=send_internal_error session=${terminalId}`)
      return true
    }
  }

  return {
    sendFromPhone: async (terminalId, text) => {
      if (await hasRoom(terminalId, text)) return core.send(terminalId, text, 'operator')
      deps.log(`[claude-watcher][send] code=input_no_room session=${terminalId}`)
      return { ok: false, code: 'input_no_room' }
    },
    stopFromPhone: turn.stop,
    sendToSession: (sessionId, text) => {
      const terminalId = deps.hub()?.terminalIdFor(sessionId) ?? null
      if (terminalId === null) return Promise.resolve({ ok: false, code: 'session_not_found' })
      return core.send(terminalId, text)
    },
    dispose: () => {
      disposed = true
      if (refreshTimer !== null) deps.timers.clearTimeout(refreshTimer)
      refreshTimer = null
      core.dispose()
    }
  }
}
