// The ONE guarded send core of the app (ruling R25) and main's adapter in front of it (spec
// 2026-12-21 scripted sessions). Both doors share this instance, so its per-terminal in-flight
// entry stops two sends into one pty: the sessions MCP server's `send_to_session`
// (`sessionsMcp.ts`) and the API's `sessions.send` (`ApiContext.sendToSession`). `index.ts` builds
// it once and calls `dispose` on quit.
//
// The adapter turns the caller's session id into the terminal it runs in (the hub's binding; an
// id with none is `session_not_found`). The core then works by terminal id, so a send in flight
// keeps its terminal across a `/clear`: `card()` reads the card the terminal is bound to NOW.
// `scripted` is the card's optional flag mapped with `=== true` (absent = off, ruling R1). The
// claude version is the one installed binary's, the answer the launch gate already read
// (`createVersionReads`, ruling R3). Screen reads flush the terminal's mirror first
// (`terminalManager.readScreen`); writes go past the operator-input observer
// (`terminalManager.writeSend`). Every getter is read at the call, so this is built before the hub
// and the terminal manager exist.
import type { SessionHub } from '../hub/sessionHub'
import { parseClaudeVersion } from '../pty/claudeVersion'
import type { OperatorInput } from '../pty/operatorInput'
import type { TerminalManager } from '../pty/terminalManager'
import { createGuardedSend, type GuardedSendCard, type GuardedSendDeps } from './guardedSend'
import type { SendToSession } from './sessionsTools'

export interface SendWiringDeps {
  /** The hub, or null before app-ready and under SMOKE (every send is then `session_not_found`). */
  hub: () => Pick<
    SessionHub,
    'terminalIdFor' | 'sessionIdForTerminal' | 'getSession' | 'questionOpenFor'
  > | null
  /** The terminal manager, or null before app-ready (a read is then null, a write false). */
  terminals: () => Pick<TerminalManager, 'readScreen' | 'writeSend'> | null
  operatorInput: Pick<OperatorInput, 'lastWriteAt' | 'writesSince'>
  /** The run's `claude --version` reads (`createVersionReads`): `last` is the launch gate's answer
   *  (undefined before any read: then `read` runs it once). */
  version: { last: () => string | null | undefined; read: () => string | null }
  timers: Pick<GuardedSendDeps, 'now' | 'setTimeout' | 'clearTimeout'>
  /** Code-only log sink. */
  log: (line: string) => void
}

export interface SendWiring {
  /** Session id → terminal → the one core. */
  sendToSession: SendToSession
  /** App quit: every send in flight settles `session_not_live`; no more writes. */
  dispose(): void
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

export function createSendWiring(deps: SendWiringDeps): SendWiring {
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

  function claudeVersion(): { major: number; minor: number } | null {
    // `null` is an answer (unreadable): only "never read" runs the blocking probe.
    const last = deps.version.last()
    const raw = last === undefined ? deps.version.read() : last
    return raw === null ? null : parseClaudeVersion(raw)
  }

  const core = createGuardedSend({
    card,
    claudeVersion,
    readScreen: (terminalId, cb) => {
      const terminals = deps.terminals()
      if (terminals === null) cb(null)
      else terminals.readScreen(terminalId, cb)
    },
    lastOperatorWriteAt: (terminalId) => deps.operatorInput.lastWriteAt(terminalId),
    operatorWritesSince: (terminalId, t) => deps.operatorInput.writesSince(terminalId, t),
    write: (terminalId, data) => deps.terminals()?.writeSend(terminalId, data) ?? false,
    ...deps.timers,
    log: deps.log
  })

  return {
    sendToSession: (sessionId, text) => {
      const terminalId = deps.hub()?.terminalIdFor(sessionId) ?? null
      if (terminalId === null) return Promise.resolve({ ok: false, code: 'session_not_found' })
      return core.send(terminalId, text)
    },
    dispose: () => core.dispose()
  }
}
