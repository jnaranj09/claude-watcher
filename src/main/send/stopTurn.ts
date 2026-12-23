// Stop for the phone's Chat view (spec 2026-12-22 "Main: Stop", machine M3, ADR 0006): one Esc
// into a `Working` card's terminal, or nothing. A second Esc on an idle claude clears the
// operator's draft, so no Esc goes out within `STOP_WINDOW_MS` of any operator write, an earlier
// Stop included. It goes out only over claude's own input box: none to a list or a dialog, which
// it would only close, to a screen with no box (an MCP form, a question menu's row, a subagent's
// view, a box scrolled out of view) or to the agent view.
//
// The Esc goes down the operator's input path (`terminalManager.input`, never `writeSend`): an
// interrupt fires no hook, so the key observer is what moves the card to idle
// (`pty/interruptKey.ts`), and the write it records ends a send in flight before its Enter. No
// state is kept here: the operator-input recorder is the memory of the last Esc.
import type { GuardedSendCard } from './guardedSend'
import { isAgentView, readInputLine } from './inputLine'
import type { ScreenRead } from './screenRead'

export const STOP_WINDOW_MS = 2000

const ESC = '\x1b'

export type StopRefusal = 'session_not_live' | 'not_working' | 'stop_recent' | 'stop_menu_open'

export type StopResult = { ok: true } | { ok: false; code: StopRefusal }

export interface StopTurnDeps {
  /** The card on this terminal, or null when there is none. */
  card(terminalId: string): GuardedSendCard | null
  /** Flush the mirror, then `cb(mirror.readScreen())`; `null` once the mirror is disposed. */
  readScreen(terminalId: string, cb: (screen: ScreenRead | null) => void): void
  /** The operator-input recorder (`pty/operatorInput.ts`). */
  lastOperatorWriteAt(terminalId: string): number | null
  /** The operator's input path: false for a gone terminal. */
  input(terminalId: string, data: string): boolean
  now(): number
  log(line: string): void
}

/** Something other than the turn would take the Esc. */
function menuOpen(screen: ScreenRead): boolean {
  const { line, suggestionList } = readInputLine(screen)
  return suggestionList || line.kind === 'dialog' || line.kind === 'absent' || isAgentView(screen)
}

export function createStopTurn(deps: StopTurnDeps): {
  stop(terminalId: string): Promise<StopResult>
} {
  /** What the card and the recorder alone refuse: asked before the read and again in it. */
  function refusal(terminalId: string): StopRefusal | null {
    const card = deps.card(terminalId)
    if (card === null) return 'session_not_live'
    if (card.status !== 'Working' || card.questionOpen) return 'not_working'
    const last = deps.lastOperatorWriteAt(terminalId)
    if (last !== null && deps.now() - last < STOP_WINDOW_MS) return 'stop_recent'
    return null
  }

  /** Inside the read callback, with no await before the write. Null: the Esc was written. */
  function pressEsc(terminalId: string, screen: ScreenRead | null): StopRefusal | null {
    const again = refusal(terminalId)
    if (again !== null) return again
    if (screen === null) return 'session_not_live'
    if (menuOpen(screen)) return 'stop_menu_open'
    return deps.input(terminalId, ESC) ? null : 'session_not_live'
  }

  return {
    stop: (terminalId) =>
      new Promise<StopResult>((resolve) => {
        let done = false
        // An id that no card holds is the caller's own text: no log line carries it.
        let session = ` session=${terminalId}`
        const log = (code: string): void =>
          deps.log(`[claude-watcher][send] code=${code}${session}`)

        /** Answer first, then log, so a throwing log cannot strand the caller. */
        function settle(code: StopRefusal | null): void {
          done = true
          resolve(code === null ? { ok: true } : { ok: false, code })
          if (code !== null) log(code)
        }

        /** A dep that throws is a bug, never an answer; the error is not logged, only the code. */
        function step(body: () => void): void {
          try {
            body()
          } catch {
            if (done) return // the log threw after the answer
            done = true
            resolve({ ok: false, code: 'session_not_live' })
            log('stop_internal_error')
          }
        }

        step(() => {
          const early = refusal(terminalId)
          if (early === 'session_not_live') session = '' // the only early cause: no card
          if (early !== null) return settle(early)
          deps.readScreen(terminalId, (screen) => step(() => settle(pressEsc(terminalId, screen))))
        })
      })
  }
}
