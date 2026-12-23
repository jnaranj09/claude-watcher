// The guarded send core (spec 2026-12-21 "The guarded send core", machine M1): the one owner of
// "type a message into a card". Its default door takes a `Scripted` card only; the paired phone's
// door (ADR 0006) skips that check and also takes a `Connecting` or `NeedsAttention` card. It
// pastes only into a visibly empty input box, and presses Enter only when the box shows exactly the
// sent text, with no operator write since the paste (the model that passed: SendGuard4, `shown = 2`
// and the sticky `opSinceP1`). A wrong Enter can approve a permission dialog or submit the
// operator's draft, so every unknown refuses.
//
// Each screen read and the write it decides happen in ONE `readScreen` callback, with no await
// between them. Built once in main's wiring; the API command, the MCP tool and the phone share it,
// so the per-terminal in-flight entry stops two sends into one pty.
import {
  SEND_CONFIRM_MS,
  SEND_CONFIRM_POLL_MS,
  SEND_QUIET_MS,
  SEND_STATUSES,
  SEND_TESTED_CLAUDE
} from './constants'
import { boxTextMatches, readInputLine, type InputLine } from './inputLine'
import type { ScreenRead } from './screenRead'

export type SendRefusal =
  | 'session_not_live'
  | 'session_not_scripted'
  | 'claude_untested'
  | 'input_not_ready'
  | 'input_has_draft'
  | 'input_recent'
  | 'send_in_progress'
  | 'send_not_confirmed'
  | 'send_left_in_box'

export type SendResult = { ok: true } | { ok: false; code: SendRefusal }

/** Who asks. `scripted` (API, MCP) takes only a `Scripted` card; `operator` (the paired phone,
 *  ADR 0006) takes any card, also one `Connecting` or `NeedsAttention` (`DOOR_STATUSES`). */
export type SendDoor = 'scripted' | 'operator'

/** The statuses each door may send into. The phone takes two more and leaves the rest to the
 *  screen. A new session stays `Connecting` until its first prompt (claude sends no hook before
 *  it): the trust question draws no box. `NeedsAttention` is claude asking in its answer, which is
 *  what the phone replies to; it is also an MCP server's input form, which draws no box either.
 *  An open question menu of claude's (`questionOpen`) is refused for both doors, but main can lose
 *  track of one: a `PreToolUse(AskUserQuestion)` with no `tool_use_id` is not tracked, and main's
 *  own `Stop` clears a subagent's open question or permission prompt. Then only the screen read
 *  refuses: those screens draw no box either. */
const DOOR_STATUSES: Readonly<Record<SendDoor, readonly string[]>> = {
  scripted: SEND_STATUSES,
  operator: [...SEND_STATUSES, 'Connecting', 'NeedsAttention']
}

/** Whether a caller may send again after each refusal: the one owner of the retry class. The
 *  API's `sessions.send` description and the MCP tool's lines are built from it. Not retryable:
 *  the card never takes text (`session_not_scripted`), the install is not tested
 *  (`claude_untested`), or our text may still sit in the box (`send_left_in_box`). */
export const SEND_RETRYABLE: Readonly<Record<SendRefusal, boolean>> = {
  session_not_live: true,
  session_not_scripted: false,
  claude_untested: false,
  input_not_ready: true,
  input_has_draft: true,
  input_recent: true,
  send_in_progress: true,
  send_not_confirmed: true,
  send_left_in_box: false
}

/** What the API and the MCP tool hand the core: main's adapter from session id to terminal
 *  (`sendWiring.ts`); an id bound to no terminal is `session_not_found`. */
export type SendToSession = (
  targetSessionId: string,
  text: string
) => Promise<SendResult | { ok: false; code: 'session_not_found' }>

export interface GuardedSendCard {
  /** The caller maps the card's optional field with `=== true` (absent = off, ruling R1). */
  scripted: boolean
  status: string
  questionOpen: boolean
}

export interface GuardedSendDeps {
  /** The card on this terminal, or null when there is none (a gone terminal). */
  card(terminalId: string): GuardedSendCard | null
  /** The installed claude's version (ruling R3), or null when it cannot be read. */
  claudeVersion(): { major: number; minor: number } | null
  /** Flush the mirror, then `cb(mirror.readScreen())`; `null` once the mirror is disposed. */
  readScreen(terminalId: string, cb: (screen: ScreenRead | null) => void): void
  /** The operator-input recorder (`pty/operatorInput.ts`). */
  lastOperatorWriteAt(terminalId: string): number | null
  /** Operator writes at a time `>= t` (ruling R11). */
  operatorWritesSince(terminalId: string, t: number): number
  /** The send writer (`terminalManager.writeSend`): false for a gone terminal. */
  write(terminalId: string, data: string): boolean
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  log(line: string): void
}

export interface GuardedSend {
  /** `door` defaults to the strict one, so a caller that forgets it is refused. */
  send(terminalId: string, text: string, door?: SendDoor): Promise<SendResult>
  /** App quit: every send in flight settles `session_not_live`, no more writes, no timer left. */
  dispose(): void
}

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'
const ENTER = '\r'
/** Ctrl+U: clears claude's input line. */
const CLEAR_LINE = '\x15'

/** One send in flight on one terminal. */
interface Flight {
  terminalId: string
  text: string
  door: SendDoor
  /** Pending poll timer, or null. */
  timer: unknown
  /** When the paste was written (step 6); operator writes at or after it are "since phase 1". */
  t1: number
  /** The paste write was attempted: from here a throw cannot say the box holds nothing of ours. */
  pasted: boolean
  done: boolean
  resolve: (result: SendResult) => void
}

/** Step 3: the installed claude's major.minor is a tested one; unknown fails closed. */
function claudeTested(version: { major: number; minor: number } | null): boolean {
  return version !== null && SEND_TESTED_CLAUDE.includes(`${version.major}.${version.minor}`)
}

/** Step 2: whether this door may send into this card at all. */
function takesText(card: GuardedSendCard, door: SendDoor): boolean {
  return door === 'operator' || card.scripted
}

/** Step 4: a status on the door's list and no question open. */
function inputReady(card: GuardedSendCard, door: SendDoor): boolean {
  return DOOR_STATUSES[door].includes(card.status) && !card.questionOpen
}

/** Step 8: the last read showed exactly our text, so Ctrl+U clears it (`send_not_confirmed`).
 *  Anything else, an empty box included (the paste may still be queued in the pty and land
 *  later), may leave our text in the box: write nothing (`send_left_in_box`). */
function lastReadIsOurs(line: InputLine, text: string): boolean {
  return line.kind === 'draft' && boxTextMatches(line.text, text)
}

/** Step 7's stops: the card check (2, 4) fails, a dialog, or a suggestion list is drawn. */
function stopsBeforeEnter(
  card: GuardedSendCard,
  door: SendDoor,
  read: { line: InputLine; suggestionList: boolean }
): boolean {
  return (
    !takesText(card, door) ||
    !inputReady(card, door) ||
    read.line.kind === 'dialog' ||
    read.suggestionList
  )
}

export function createGuardedSend(deps: GuardedSendDeps): GuardedSend {
  const inFlight = new Map<string, Flight>()
  let disposed = false

  function logCode(code: SendRefusal, terminalId: string | null): void {
    const session = terminalId === null ? '' : ` session=${terminalId}`
    deps.log(`[claude-watcher][send] code=${code}${session}`)
  }

  /** The id a refusal before any flight may log: one that no card holds is the caller's own text.
   *  A lookup that throws is a bug of ours, not an unknown id. */
  function loggableId(terminalId: string): string | null {
    try {
      return deps.card(terminalId) === null ? null : terminalId
    } catch {
      return terminalId
    }
  }

  /** Settle a flight: free the terminal and answer the caller FIRST, so a throwing timer or log
   *  dep after it can never strand the entry or the promise. A log that throws goes to the
   *  caller's `step` (or `dispose`'s), which finds the flight done. */
  function finish(flight: Flight, result: SendResult): void {
    if (flight.done) return
    flight.done = true
    if (inFlight.get(flight.terminalId) === flight) inFlight.delete(flight.terminalId)
    const timer = flight.timer
    flight.timer = null
    flight.resolve(result)
    if (timer !== null) {
      try {
        deps.clearTimeout(timer)
      } catch {
        // The poll it guards finds the flight done and writes nothing.
        deps.log(`[claude-watcher][send] code=send_timer_clear_failed session=${flight.terminalId}`)
      }
    }
    if (!result.ok) logCode(result.code, flight.terminalId)
  }

  const refuse = (flight: Flight, code: SendRefusal): void => finish(flight, { ok: false, code })

  /** A dep threw (a bug, never an answer): settle with no further write. Before the paste the
   *  box holds nothing of ours (`session_not_live`); from the paste write on it may
   *  (`send_left_in_box`, not retryable). The error itself is never logged: it may carry text. */
  function internalError(flight: Flight): void {
    if (flight.done) return
    deps.log(`[claude-watcher][send] code=send_internal_error session=${flight.terminalId}`)
    refuse(flight, flight.pasted ? 'send_left_in_box' : 'session_not_live')
  }

  /** Run one step of a flight; a throw settles it (no stuck entry, nothing escapes a timer). */
  function step(flight: Flight, body: () => void): void {
    try {
      body()
    } catch {
      internalError(flight)
    }
  }

  /** Steps 4 and 5 on a card already found live (the version is the install's, step 3). */
  function readyRefusal(
    terminalId: string,
    card: GuardedSendCard,
    door: SendDoor
  ): SendRefusal | null {
    if (!inputReady(card, door)) return 'input_not_ready'
    const last = deps.lastOperatorWriteAt(terminalId)
    if (last !== null && deps.now() - last < SEND_QUIET_MS) return 'input_recent'
    return null
  }

  /** Steps 1–5: the checks before any read. */
  function precheck(terminalId: string, door: SendDoor): SendRefusal | null {
    if (inFlight.has(terminalId)) return 'send_in_progress'
    if (disposed) return 'session_not_live'
    const card = deps.card(terminalId)
    if (card === null) return 'session_not_live'
    if (!takesText(card, door)) return 'session_not_scripted'
    if (!claudeTested(deps.claudeVersion())) return 'claude_untested'
    return readyRefusal(terminalId, card, door)
  }

  /** Step 6, inside the read callback: paste only into a visibly empty box. */
  function phase1(flight: Flight, screen: ScreenRead | null): void {
    if (flight.done) return
    if (screen === null) return refuse(flight, 'session_not_live')
    // The read may come later than the checks (a mirror flush): check the card again.
    const card = deps.card(flight.terminalId)
    if (card === null) return refuse(flight, 'session_not_live')
    const again = takesText(card, flight.door)
      ? readyRefusal(flight.terminalId, card, flight.door)
      : 'session_not_scripted'
    if (again !== null) return refuse(flight, again)
    const { line } = readInputLine(screen)
    if (line.kind === 'draft') return refuse(flight, 'input_has_draft')
    if (line.kind !== 'empty') return refuse(flight, 'input_not_ready')
    flight.t1 = deps.now()
    flight.pasted = true
    if (!deps.write(flight.terminalId, `${PASTE_START}${flight.text}${PASTE_END}`)) {
      return refuse(flight, 'session_not_live')
    }
    schedulePoll(flight)
  }

  function schedulePoll(flight: Flight): void {
    flight.timer = deps.setTimeout(() => {
      flight.timer = null
      step(flight, () => {
        if (flight.done) return
        deps.readScreen(flight.terminalId, (screen) => step(flight, () => phase2(flight, screen)))
      })
    }, SEND_CONFIRM_POLL_MS)
  }

  /** Step 7, inside the read callback: Enter only on exactly our text. */
  function phase2(flight: Flight, screen: ScreenRead | null): void {
    if (flight.done) return
    const card = deps.card(flight.terminalId)
    if (screen === null || card === null) return refuse(flight, 'session_not_live')
    // Sticky: any operator write since the paste ends the send, whatever the box shows.
    if (deps.operatorWritesSince(flight.terminalId, flight.t1) > 0) {
      return refuse(flight, 'send_left_in_box')
    }
    const read = readInputLine(screen)
    if (stopsBeforeEnter(card, flight.door, read)) return notConfirmed(flight, read.line)
    if (read.line.kind === 'draft') return confirmDraft(flight, read.line.text)
    // `empty` (not drawn yet) or `absent` (a redraw): wait, up to the deadline.
    if (deps.now() - flight.t1 >= SEND_CONFIRM_MS) return notConfirmed(flight, read.line)
    schedulePoll(flight)
  }

  /** Step 7's draft: exactly our text → Enter in this same callback; any other text → stop. */
  function confirmDraft(flight: Flight, drawn: string): void {
    if (!boxTextMatches(drawn, flight.text)) return refuse(flight, 'send_left_in_box')
    if (!deps.write(flight.terminalId, ENTER)) return refuse(flight, 'session_not_live')
    finish(flight, { ok: true })
  }

  /** Step 8: no operator write since `t1` here (phase 2 checked it in this same callback). */
  function notConfirmed(flight: Flight, line: InputLine): void {
    if (!lastReadIsOurs(line, flight.text)) return refuse(flight, 'send_left_in_box')
    if (!deps.write(flight.terminalId, CLEAR_LINE)) return refuse(flight, 'session_not_live')
    refuse(flight, 'send_not_confirmed')
  }

  return {
    send(terminalId, text, door = 'scripted') {
      let refusal: SendRefusal | null
      try {
        refusal = precheck(terminalId, door)
      } catch {
        // A dep threw before any flight or write: nothing to clean up, nothing of ours in the box.
        deps.log(`[claude-watcher][send] code=send_internal_error session=${terminalId}`)
        refusal = 'session_not_live'
      }
      if (refusal !== null) {
        logCode(refusal, loggableId(terminalId))
        return Promise.resolve({ ok: false, code: refusal })
      }
      return new Promise<SendResult>((resolve) => {
        const flight: Flight = {
          terminalId,
          text,
          door,
          timer: null,
          t1: 0,
          pasted: false,
          done: false,
          resolve
        }
        inFlight.set(terminalId, flight)
        step(flight, () =>
          deps.readScreen(terminalId, (screen) => step(flight, () => phase1(flight, screen)))
        )
      })
    },
    dispose() {
      disposed = true
      for (const flight of [...inFlight.values()]) {
        step(flight, () => refuse(flight, 'session_not_live'))
      }
    }
  }
}
