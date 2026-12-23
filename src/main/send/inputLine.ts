// Spec 2026-12-21 "The input-line reader" (rules 1–5): is claude's input box visibly empty, a
// draft, under a dialog, or not there at all? Pure: it reads a `ScreenRead`, nothing else.
// Every unknown is `absent`, which the guarded send refuses (fail closed). The phone's Stop
// (`stopTurn.ts`) reads it too, and goes on when the box is `absent` with the cursor shown.
import { DIALOG_MARKERS, DIALOG_MARKER_ROWS } from './constants'
import type { ScreenCell, ScreenRead } from './screenRead'

export type InputLine =
  | { kind: 'empty' }
  | {
      kind: 'draft'
      /** The box's characters, row prefixes removed. Rows of a wrapped or multi-line draft are
       *  joined with `\n`: compare with `boxTextMatches`, never `===`. */
      text: string
    }
  | { kind: 'absent' }
  | { kind: 'dialog' }

const RULE = '─'
const PROMPT = '❯'
/** Box rows start with `❯ ` or two spaces; the text starts after them. */
const PREFIX = 2
const MARKERS = DIALOG_MARKERS.map((m) => m.toLowerCase())

const isBlank = (cell: ScreenCell): boolean => cell.ch === ' ' || cell.ch === ''
const textOf = (row: readonly ScreenCell[]): string => row.map((c) => c.ch).join('')

function isFullRule(row: readonly ScreenCell[], cols: number): boolean {
  return row.length === cols && cols > 0 && row.every((c) => c.ch === RULE)
}

/** Rule 1: the first row starts with `❯` at column 0, the next ones with two spaces. */
function isBoxContent(rows: readonly (readonly ScreenCell[])[]): boolean {
  return rows.every((row, i) =>
    i === 0 ? row[0]?.ch === PROMPT : row[0]?.ch === ' ' && row[1]?.ch === ' '
  )
}

/** Rule 1: the lowest pair of full-width rule rows holding a box. `[top, bottom]` or null. */
export function findBox(screen: ScreenRead): [number, number] | null {
  const rules: number[] = []
  screen.rows.forEach((row, y) => {
    if (isFullRule(row, screen.cols)) rules.push(y)
  })
  for (let i = rules.length - 1; i > 0; i--) {
    const top = rules[i - 1]
    const bottom = rules[i]
    if (top === undefined || bottom === undefined || bottom - top < 2) continue
    if (isBoxContent(screen.rows.slice(top + 1, bottom))) return [top, bottom]
  }
  return null
}

/** Rule 2: a marker in the rows right above the box (claude's output higher up may quote it). */
function dialogAbove(screen: ScreenRead, top: number): boolean {
  return screen.rows.slice(Math.max(0, top - DIALOG_MARKER_ROWS), top).some((row) => {
    const text = textOf(row).toLowerCase()
    return MARKERS.some((m) => text.includes(m))
  })
}

/** Rule 5: the row under the lower border is spaces, then `❯ /` (S7). */
function suggestionListUnder(screen: ScreenRead, bottom: number): boolean {
  const row = screen.rows[bottom + 1]
  return row !== undefined && /^ +❯ \//.test(textOf(row))
}

export function readInputLine(screen: ScreenRead): { line: InputLine; suggestionList: boolean } {
  const box = findBox(screen)
  if (box === null) return { line: { kind: 'absent' }, suggestionList: false }
  const [top, bottom] = box
  const suggestionList = suggestionListUnder(screen, bottom)
  if (dialogAbove(screen, top)) return { line: { kind: 'dialog' }, suggestionList }
  // Rule 3: claude shows the cursor in its text area while the box takes keys.
  const cursorInside =
    screen.cursorRow > top &&
    screen.cursorRow < bottom &&
    screen.cursorCol >= PREFIX &&
    screen.cursorCol < screen.cols
  if (screen.cursorHidden || !cursorInside) return { line: { kind: 'absent' }, suggestionList }
  return { line: readBox(screen, top, bottom), suggestionList }
}

/** Rule 4, for a box that takes keys. Dim text is claude's (placeholder, suggested prompt); the
 *  operator's is not dim. Ruling R22, stricter: `empty` also needs a one-row box with the cursor
 *  at the text's start. A blank or dim box that is taller, or has the cursor further on, holds the
 *  operator's buffer (a typed space, Shift+Enter, a dim `[Pasted text #N]` label): a draft, dim
 *  cells included. */
function readBox(screen: ScreenRead, top: number, bottom: number): InputLine {
  const content = screen.rows.slice(top + 1, bottom).map((row) => row.slice(PREFIX))
  if (!content.every((row) => row.every((c) => isBlank(c) || c.dim))) {
    return { kind: 'draft', text: boxText(content, false) }
  }
  const atStart = bottom - top === 2 && screen.cursorRow === top + 1 && screen.cursorCol === PREFIX
  return atStart ? { kind: 'empty' } : { kind: 'draft', text: boxText(content, true) }
}

/** The box rows' text (prefixes already removed), each row trimmed at the end, joined by `\n`. */
function boxText(content: readonly (readonly ScreenCell[])[], withDim: boolean): string {
  return content
    .map((row) =>
      row
        .filter((c) => withDim || !c.dim)
        .map((c) => c.ch)
        .join('')
        .trimEnd()
    )
    .join('\n')
    .trimEnd()
}

/** The box draws a long text over several rows: compare with all whitespace removed. */
export function boxTextMatches(drawn: string, sent: string): boolean {
  return drawn.replace(/\s/g, '') === sent.replace(/\s/g, '')
}
