// Spec 2026-12-21 "The input-line reader" (rules 1–5): is claude's input box visibly empty, a
// draft, under a dialog, or not there at all? Pure: it reads a `ScreenRead`, nothing else.
// Every unknown is `absent`, which the guarded send refuses (fail closed), and so does the phone's
// Stop (`stopTurn.ts`), which also asks `isAgentView`. The phone's activity dots use `findBox` too
// (`chat/screenSigns.ts`).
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
/** How the dim placeholder starts in a subagent's view: its box looks like the session's, but the
 *  text would go to the subagent. */
const SUBAGENT_PLACEHOLDER = 'Message @'
/** The placeholder of the agent view's box (`__fixtures__/2.1/views/agents-view-*`). */
const AGENT_VIEW_PLACEHOLDER = 'describe a task for a new session'

const isBlank = (cell: ScreenCell): boolean => cell.ch === ' ' || cell.ch === ''
const textOf = (row: readonly ScreenCell[]): string => row.map((c) => c.ch).join('')

function isFullRule(row: readonly ScreenCell[], cols: number): boolean {
  return row.length === cols && cols > 0 && row.every((c) => c.ch === RULE)
}

/** Rule 1, the top border of a named session (every launch passes `-n`): `──── name ─`, with one
 *  `─` at the right. A name that fills the row leaves no `─` at the left (a longer one is cut with
 *  `…`), so the row then starts with one space. A box row never matches: it starts with `❯` or two
 *  spaces. */
function isNamedRule(row: readonly ScreenCell[], cols: number): boolean {
  if (row.length !== cols || row[cols - 1]?.ch !== RULE || row[cols - 2]?.ch !== ' ') return false
  const space = row.findIndex((c) => c.ch !== RULE)
  const first = row[space + 1]
  return row[space]?.ch === ' ' && space + 1 < cols - 2 && first !== undefined && !isBlank(first)
}

/** Rule 1: the first row starts with `❯` at column 0, the next ones with two spaces. */
function isBoxContent(rows: readonly (readonly ScreenCell[])[]): boolean {
  return rows.every((row, i) =>
    i === 0 ? row[0]?.ch === PROMPT : row[0]?.ch === ' ' && row[1]?.ch === ' '
  )
}

/** Rule 1: the lowest pair of border rows holding a box: a full-width rule below, and above it a
 *  full-width rule or a named one. `[top, bottom]` or null. */
export function findBox(screen: ScreenRead): [number, number] | null {
  const borders: { y: number; full: boolean }[] = []
  screen.rows.forEach((row, y) => {
    const full = isFullRule(row, screen.cols)
    if (full || isNamedRule(row, screen.cols)) borders.push({ y, full })
  })
  for (let i = borders.length - 1; i > 0; i--) {
    const top = borders[i - 1]?.y
    const lower = borders[i]
    if (top === undefined || !lower?.full || lower.y - top < 2) continue
    const bottom = lower.y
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
 *  operator's is not dim. A subagent view's placeholder is `absent`; so is a suggested prompt that
 *  starts the same way, which is accepted: a narrower rule could miss a subagent's view. Ruling
 *  R22, stricter: `empty` also needs a one-row box with the cursor at the text's start. A blank or
 *  dim box that is taller, or has the cursor further on, holds the operator's buffer (a typed
 *  space, Shift+Enter, a dim `[Pasted text #N]` label): a draft, dim cells included. */
function readBox(screen: ScreenRead, top: number, bottom: number): InputLine {
  const content = screen.rows.slice(top + 1, bottom).map((row) => row.slice(PREFIX))
  if (!content.every((row) => row.every((c) => isBlank(c) || c.dim))) {
    return { kind: 'draft', text: boxText(content, false) }
  }
  const shown = boxText(content, true)
  if (shown.startsWith(SUBAGENT_PLACEHOLDER)) return { kind: 'absent' }
  const atStart = bottom - top === 2 && screen.cursorRow === top + 1 && screen.cursorCol === PREFIX
  return atStart ? { kind: 'empty' } : { kind: 'draft', text: shown }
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

/** The box is the agent view's, where an Esc would not reach the turn. Its placeholder is grey,
 *  not dim, so it reads as a draft: the cursor at the text's start tells it from the same words
 *  typed. A text typed in that view is not told apart from a draft. */
export function isAgentView(screen: ScreenRead): boolean {
  const box = findBox(screen)
  if (box === null) return false
  const [top, bottom] = box
  if (screen.cursorRow !== top + 1 || screen.cursorCol !== PREFIX) return false
  const content = screen.rows.slice(top + 1, bottom).map((row) => row.slice(PREFIX))
  return boxTextMatches(boxText(content, true), AGENT_VIEW_PLACEHOLDER)
}

/** The box draws a long text over several rows: compare with all whitespace removed. */
export function boxTextMatches(drawn: string, sent: string): boolean {
  return drawn.replace(/\s/g, '') === sent.replace(/\s/g, '')
}
