// What the terminal manager's events do on the board, and what a window that mounts is told about
// the size. Extracted from registerTerminalIpc.ts so each is unit-tested without Electron
// (terminalEvents.test.ts); the IPC wiring only supplies the seams.
import { interruptKeyName, isInterruptKey } from '../pty/interruptKey'
import type { InputSource, SizeOwnerEvent, TerminalManagerOptions } from '../pty/terminalManager'
import type { OperatorInput } from '../pty/operatorInput'
import type { SessionHub } from '../hub/sessionHub'

/** The hub's key seams `routeTerminalInput` reads. */
export type TerminalInputHub = Pick<
  SessionHub,
  'sessionIdForTerminal' | 'keyLaunched' | 'interruptLaunched'
>

/**
 * ESCAPE (and CTRL+C on a Working card, ST-4) = INTERRUPT. Probe-verified on claude 2.1.250
 * (Ctrl+C on 2.1.289): interrupting a turn fires NO hook of any kind, and when interrupted early it
 * leaves no transcript trace either — claude just cancels and restores the prompt. So the keystroke
 * the app is already forwarding is the ONLY evidence the session went idle, and without it the card
 * keeps saying `Working` until the operator next uses the session.
 *
 * After an interrupt claude sits at its prompt waiting, and the operator is the one who pressed the
 * key — so this is idle-by-truth: the calm column, no notification. Guarded on an ACTUAL status
 * change (`interruptDemotes`, in the hub) so a stray Escape (closing a menu) or a Ctrl+C at an idle
 * prompt cannot emit a pointless delta. Never logs `data` — that is what the operator is typing.
 */
export function routeTerminalInput(
  hub: TerminalInputHub | null,
  terminalId: string,
  data: string,
  source: InputSource
): void {
  // Only single-key chunks matter (Escape, Ctrl+C, or an answer to a permission prompt); a paste or
  // typed text is never looked up.
  if (data.length !== 1) return
  // The hub knows the session: only an app-LAUNCHED terminal has one; a plain shell has none, and an
  // Escape there is just an Escape.
  const sessionId = hub?.sessionIdForTerminal(terminalId) ?? null
  if (hub === null || sessionId === null) return
  if (!isInterruptKey(data)) {
    hub.keyLaunched(sessionId, data, source)
    return
  }
  // The key was SEEN on the pty. What the board then does about it is logged by demoteOnInterrupt
  // (`interrupt_key` when it demotes) — two facts, two lines.
  console.log(
    `[c9watch][pty] code=interrupt_key_seen session=${sessionId} key=${interruptKeyName(data)}`
  )
  hub.interruptLaunched(sessionId, data)
}

/** xterm's own answer to focus reporting (`?1004h`, which claude turns on), sent down the input path
 *  with no key pressed. It never changes claude's input box, so it is not an operator write. Only a
 *  chunk that is exactly one report: anything else counts, so a send fails closed (R23). */
function isFocusReport(data: string): boolean {
  return data === '\x1b[I' || data === '\x1b[O'
}

/** The terminal manager's input observers: every chunk on the input path but a lone focus report is
 *  first noted as an operator write (no bytes kept), then routed; a terminal that is gone is
 *  forgotten. */
export function terminalInputHooks(
  operatorInput: Pick<OperatorInput, 'note' | 'drop'>,
  getHub: () => TerminalInputHub | null
): Required<Pick<TerminalManagerOptions, 'onInput' | 'onEnded'>> {
  return {
    onInput: (terminalId, data, source) => {
      if (!isFocusReport(data)) operatorInput.note(terminalId)
      routeTerminalInput(getHub(), terminalId, data, source)
    },
    onEnded: (terminalId) => operatorInput.drop(terminalId)
  }
}

/** The steps of a pty's exit, in order; each is a seam so the order is testable. */
export interface TerminalExitSteps {
  /** Session-rebind — a dead pty can never be adopted: drop its orphan record (hygiene). */
  clearOrphan(terminalId: string): void
  /** The dead-pane push; with no window attached there is no pane to flip. */
  pushDeadPane(terminalId: string, exitCode: number, signal: number | undefined): void
  /** Story 6.3 FAST REMOVAL: a launched claude that exits removes (archives) its card. */
  removeBoundCard(terminalId: string): void
  /** The hub forgets the terminal's label and workspace. */
  terminalEnded(terminalId: string): void
  /** Card shell pane — the shell dies with its parent. */
  stopCompanion(terminalId: string): void
}

/** A pty ended. The dead-pane push goes BEFORE the card removal, so the renderer flips the pane
 *  (`CH.terminalExit`) before `session.removed` makes the card vanish. */
export function handleTerminalExit(
  terminalId: string,
  exitCode: number,
  signal: number | undefined,
  steps: TerminalExitSteps
): void {
  steps.clearOrphan(terminalId)
  steps.pushDeadPane(terminalId, exitCode, signal)
  steps.removeBoundCard(terminalId)
  steps.terminalEnded(terminalId)
  steps.stopCompanion(terminalId)
}

/** A window mounting while the phone owns the size (a reload) missed the owner push: the event to
 *  say again, or null when the desktop owns it (nothing to say). */
export function sizeOwnerReplay(owner: SizeOwnerEvent | null): SizeOwnerEvent | null {
  return owner !== null && owner.owner === 'phone' ? owner : null
}
