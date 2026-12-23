// Spec 2026-12-22 "Main: Send", the room check: will claude's input box still be fully on screen
// once `text` is pasted into it? The send core confirms a text only when it sees both borders
// (`inputLine.ts`), so a text too tall for a phone-sized terminal would be left in the box. This
// is a forecast that saves that paste, not a guard: Enter stays decided by the core alone.
import { findBox, readInputLine } from './inputLine'
import type { ScreenCell, ScreenRead } from './screenRead'

/** Columns of a box row that hold no text: the `❯ ` prefix and two more at the right. */
const BOX_MARGIN = 4
/** Rows needed beside the text and what sits under the box: two borders and one spare row. */
const BOX_FRAME_ROWS = 3
/** Characters a terminal draws two columns wide: East Asian wide ranges, emoji drawn as pictures
 *  and the astral planes. */
const WIDE =
  /[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{10000}-\u{10ffff}]/u

const charColumns = (ch: string): number => (WIDE.test(ch) ? 2 : 1)

const columns = (word: string): number =>
  Array.from(word).reduce((sum, ch) => sum + charColumns(ch), 0)

/** The rows `text` takes, wrapped by words at `width`; a longer word is cut. */
function wrappedRows(text: string, width: number): number {
  let rows = 1
  let used = -1 // nothing on this row yet: the next word needs no space before it
  for (const word of text.split(' ')) {
    const size = columns(word)
    if (used + 1 + size <= width) {
      used += 1 + size
      continue
    }
    if (used >= 0) rows += 1
    // Cut character by character: a wide one that does not fit leaves a column empty.
    used = 0
    for (const ch of word) {
      const wide = charColumns(ch)
      if (used + wide > width) {
        rows += 1
        used = 0
      }
      used += wide
    }
  }
  return rows
}

/** Rows under the box's lower border, without the blank rows at the screen's end: claude grows
 *  into those before anything scrolls. */
function rowsBelow(rows: readonly (readonly ScreenCell[])[], bottom: number): number {
  const drawn = rows.findLastIndex((row) => row.some((c) => c.ch !== ' ' && c.ch !== ''))
  return Math.max(0, drawn - bottom)
}

/** False only when the box is visibly empty and `text` would not fit. Any other screen is true:
 *  the send core reads it and gives the refusal. */
export function fitsOnScreen(screen: ScreenRead, text: string): boolean {
  const box = findBox(screen)
  if (box === null || readInputLine(screen).line.kind !== 'empty') return true
  const rows = wrappedRows(text, Math.max(1, screen.cols - BOX_MARGIN))
  return rows === 1 || rows + BOX_FRAME_ROWS + rowsBelow(screen.rows, box[1]) <= screen.rows.length
}
