// Spec 2026-12-21 "The input-line reader": what the mirror's `readScreen()` gives the guarded send.
// Plain data, no xterm types, so the reader and the fake claude build and read it alike.

/** One terminal cell: its character and whether it is drawn dim (SGR 2). */
export interface ScreenCell {
  /** `' '` for an empty cell; `''` for the second column of a wide character. */
  ch: string
  dim: boolean
}

/** The viewport of the active buffer, as drawn at one moment. */
export interface ScreenRead {
  /** Top to bottom, each `cols` cells long. */
  rows: ScreenCell[][]
  /** The cursor, in viewport coordinates (0-based). */
  cursorRow: number
  cursorCol: number
  /** DECTCEM: claude hides the cursor while a dialog has no input box (S4). */
  cursorHidden: boolean
  cols: number
}
