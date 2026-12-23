// Spec 2026-12-21 "Global Constraints": the guarded send's core constants, in one place.

/** The terminal must be quiet (no operator write) this long before a send pastes. */
export const SEND_QUIET_MS = 500
/** How long the send waits for claude to take the pasted text before it gives up. */
export const SEND_CONFIRM_MS = 1500
/** How often the send re-reads the screen while it waits. */
export const SEND_CONFIRM_POLL_MS = 50
/** The claude versions (major.minor) the input-line reader is tested on: each has its captures in
 *  `__fixtures__/<version>/` (guard: `testedClaude.guard.test.ts`). */
export const SEND_TESTED_CLAUDE: readonly string[] = ['2.1']
/** Words of an open claude dialog, matched case-insensitively in the `DIALOG_MARKER_ROWS` rows
 *  above the input box: claude 2.1 draws `esc to cancel` (trust and permission dialogs) and its
 *  own fake in tests draws `Esc to cancel`. */
export const DIALOG_MARKERS: readonly string[] = [
  'Send or clear your message to answer',
  'esc to cancel'
]
/** How many rows above the box's top border the reader looks for a dialog marker. */
export const DIALOG_MARKER_ROWS = 8
/** The hook statuses a send may land on; the phone's door adds to them (`guardedSend.ts`). */
export const SEND_STATUSES: readonly string[] = ['WaitingForInput', 'YourTurn', 'Working']
