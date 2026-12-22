// A fake claude for the guarded send's invariant tests (spec 2026-12-21 "Invariants" I1, I2).
// LOCKED helper (`docs/agent/invariants.lock`): a builder never edits this file; changing it is
// the owner's act, like changing the invariant tests that drive it.
//
// What it models, from the spike (spec "Approaches", S1–S6), and nothing more:
// - ONE FIFO pty. Main is its only writer: the send's bytes (`write`) and the operator's keys
//   (`operatorKey`) queue in the order they are written. claude reads them in that order, one unit
//   per `step()`: a bracketed paste, `\r`, Ctrl+U (`\x15`) or one key.
// - claude's own input buffer, and a LAZY draw: `screen()` shows the buffer as of the last
//   `draw()`, never the live one (the mirror lags claude; claude lags the queue).
// - The input box as claude draws it (S1, S2): a full-width `─` row, `❯ ` and the text (rows after
//   the first start with two spaces), a full-width `─` row, the cursor visible inside the box. An
//   empty box shows a dim placeholder after `❯ ` (S1).
// - A dialog claude may open at any time (`openDialog`, drawn at the next `draw()`): with an empty
//   buffer it draws no box and hides the cursor (S4); a key or a paste while it is open opens a
//   draft box under it, with the line `Send or clear your message to answer` (S4).
// - Enter (S5, S6): with text in the buffer it submits the text (under a dialog, as a queued
//   message; the dialog stays open); with an EMPTY buffer under a dialog it picks the highlighted
//   option and closes the dialog. Every `\r` the SEND writes records, at the moment claude consumes
//   it, what it landed on (`enterLandedOn`), as the model's `bad` does:
//     `ours-only`          the buffer is exactly the characters of one paste the send wrote
//     `joined`             anything else in the buffer (an operator key, two pastes, a partial one)
//     `empty-under-dialog` an empty buffer under an open dialog (would approve the dialog)
//     `empty`              an empty buffer and no dialog
//   An operator's own `\r` is the operator's business and records nothing.
// - The operator-input recorder (`operatorKey` notes the write at `now()`): what main's recorder
//   tells the send core. A write at the same millisecond as `t` counts as "since `t`".
// Not modelled: wide characters (one column per code point), scrollback, colours other than dim,
// shell mode (S8) and the hook status (the caller decides what `card()` says).
import type { ScreenCell, ScreenRead } from '../screenRead'

export type EnterLanding = 'ours-only' | 'joined' | 'empty-under-dialog' | 'empty'

type Unit =
  | { kind: 'paste'; text: string; from: 'send' | 'op' }
  | { kind: 'enter'; from: 'send' | 'op' }
  | { kind: 'clear'; from: 'send' | 'op' }
  | { kind: 'key'; ch: string; from: 'send' | 'op' }

/** One character in claude's buffer, and which write put it there. */
interface BufferChar {
  ch: string
  from: 'send' | 'op'
  /** The send paste it came from (1, 2, …), or 0 for an operator key. */
  pasteId: number
}

interface Drawn {
  text: string
  dialogOpen: boolean
}

export interface FakeClaude {
  /** The pty: bytes the send core writes, split into units and queued FIFO. */
  write(data: string): void
  /** claude reads the next queued unit. False when the queue is empty. */
  step(): boolean
  /** The mirror shows claude's buffer and dialog as they are now. */
  draw(): void
  /** claude opens a permission dialog (shown at the next `draw()`). */
  openDialog(): void
  /** The operator types `ch` into this terminal: queued like any byte, and noted by the recorder. */
  operatorKey(ch: string): void
  /** What `readScreen()` returns: the last drawn state. */
  screen(): ScreenRead
  /** The terminal is gone: the mirror reads `null` from now on. */
  dispose(): void
  /** The operator-input recorder, as main's `lastOperatorWriteAt` / `operatorWritesSince`. */
  lastOperatorWriteAt(): number | null
  operatorWritesSince(t: number): number
  /** What each send `\r` landed on, in the order claude consumed them. */
  readonly enterLandedOn: EnterLanding[]
  /** Units written and not yet read by claude. */
  queued(): number
  readonly disposed: boolean
}

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'
const HEIGHT = 24
const PLACEHOLDER = 'Try "fix the failing test"'
const DIALOG_ROWS = [
  'Bash command',
  '  npm test',
  'Do you want to proceed?',
  '❯ 1. Yes',
  '  2. No',
  'Esc to cancel'
]
const ANSWER_LINE = 'Send or clear your message to answer'

/** Split one write into the units claude reads one at a time. */
function splitUnits(data: string, from: 'send' | 'op'): Unit[] {
  const units: Unit[] = []
  let rest = data
  while (rest.length > 0) {
    if (rest.startsWith(PASTE_START)) {
      const end = rest.indexOf(PASTE_END)
      const stop = end === -1 ? rest.length : end
      units.push({ kind: 'paste', text: rest.slice(PASTE_START.length, stop), from })
      rest = end === -1 ? '' : rest.slice(end + PASTE_END.length)
      continue
    }
    const ch = String.fromCodePoint(rest.codePointAt(0) ?? 0)
    rest = rest.slice(ch.length)
    if (ch === '\r') units.push({ kind: 'enter', from })
    else if (ch === '\x15') units.push({ kind: 'clear', from })
    else units.push({ kind: 'key', ch, from })
  }
  return units
}

function cells(text: string, cols: number, dimFrom = Number.POSITIVE_INFINITY): ScreenCell[] {
  const chars = [...text].slice(0, cols)
  const row: ScreenCell[] = chars.map((ch, i) => ({ ch, dim: i >= dimFrom }))
  while (row.length < cols) row.push({ ch: ' ', dim: false })
  return row
}

/** The box rows for `text` (S1, S2): the first row `❯ `, the next ones two spaces. */
function boxRows(
  text: string,
  cols: number
): { rows: ScreenCell[][]; cursorRow: number; cursorCol: number } {
  const rule = cells('─'.repeat(cols), cols)
  if (text.length === 0) {
    return {
      rows: [rule, cells(`❯ ${PLACEHOLDER}`, cols, 2), rule],
      cursorRow: 1,
      cursorCol: 2
    }
  }
  const width = cols - 2
  const chars = [...text]
  const lines: string[] = []
  for (let i = 0; i < chars.length; i += width) lines.push(chars.slice(i, i + width).join(''))
  const last = lines[lines.length - 1] ?? ''
  const rows = lines.map((line, i) => cells(`${i === 0 ? '❯ ' : '  '}${line}`, cols))
  return {
    rows: [rule, ...rows, rule],
    cursorRow: lines.length,
    cursorCol: 2 + [...last].length
  }
}

function classify(
  buffer: readonly BufferChar[],
  dialogOpen: boolean,
  pastes: Map<number, number>
): EnterLanding {
  if (buffer.length === 0) return dialogOpen ? 'empty-under-dialog' : 'empty'
  const first = buffer[0]
  if (first === undefined || first.from !== 'send') return 'joined'
  const oneWholePaste =
    buffer.every((c) => c.from === 'send' && c.pasteId === first.pasteId) &&
    pastes.get(first.pasteId) === buffer.length
  return oneWholePaste ? 'ours-only' : 'joined'
}

export function createFakeClaude(opts: { width?: number; now?: () => number } = {}): FakeClaude {
  const cols = opts.width ?? 80
  const now = opts.now ?? ((): number => 0)
  const queue: Unit[] = []
  let buffer: BufferChar[] = []
  let dialogOpen = false
  let drawn: Drawn = { text: '', dialogOpen: false }
  let disposed = false
  let pasteCount = 0
  /** Paste id → its length in characters, to tell a whole paste from part of one. */
  const pastes = new Map<number, number>()
  const operatorWrites: number[] = []
  const enterLandedOn: EnterLanding[] = []

  function consume(unit: Unit): void {
    switch (unit.kind) {
      case 'paste': {
        const chars = [...unit.text]
        const pasteId = unit.from === 'send' ? ++pasteCount : 0
        if (pasteId !== 0) pastes.set(pasteId, chars.length)
        buffer.push(...chars.map((ch) => ({ ch, from: unit.from, pasteId })))
        return
      }
      case 'key':
        buffer.push({ ch: unit.ch, from: unit.from, pasteId: 0 })
        return
      case 'clear':
        buffer = []
        return
      case 'enter':
        if (unit.from === 'send') enterLandedOn.push(classify(buffer, dialogOpen, pastes))
        // S5: text under a dialog is sent as a queued message and the dialog stays; an empty
        // buffer under a dialog picks the highlighted option, which closes it.
        if (buffer.length === 0 && dialogOpen) dialogOpen = false
        buffer = []
        return
    }
  }

  function screen(): ScreenRead {
    const output = [cells('● Done.', cols)]
    let tail: ScreenCell[][]
    let cursorRow: number
    let cursorCol: number
    let cursorHidden = false
    if (drawn.dialogOpen && drawn.text.length === 0) {
      // S4: no input box, cursor hidden.
      tail = DIALOG_ROWS.map((line) => cells(line, cols))
      cursorRow = tail.length - 1
      cursorCol = 0
      cursorHidden = true
    } else {
      const dialog = drawn.dialogOpen
        ? [...DIALOG_ROWS, ANSWER_LINE].map((line) => cells(line, cols))
        : []
      const box = boxRows(drawn.text, cols)
      const footer = /^\/\S+$/.test(drawn.text)
        ? [cells('  ❯ /usage (cost)', cols)] // S7: a bare slash command draws a suggestion list
        : [cells('  ? for shortcuts', cols)]
      tail = [...dialog, ...box.rows, ...footer]
      cursorRow = dialog.length + box.cursorRow
      cursorCol = box.cursorCol
    }
    const content = [...output, ...tail]
    const pad = Math.max(0, HEIGHT - content.length)
    const rows = [...Array.from({ length: pad }, () => cells('', cols)), ...content]
    return { rows, cursorRow: cursorRow + output.length + pad, cursorCol, cursorHidden, cols }
  }

  return {
    write(data) {
      queue.push(...splitUnits(data, 'send'))
    },
    step() {
      const unit = queue.shift()
      if (unit === undefined) return false
      consume(unit)
      return true
    },
    draw() {
      drawn = { text: buffer.map((c) => c.ch).join(''), dialogOpen }
    },
    openDialog() {
      dialogOpen = true
    },
    operatorKey(ch) {
      queue.push(...splitUnits(ch, 'op'))
      operatorWrites.push(now())
    },
    screen,
    dispose() {
      disposed = true
    },
    lastOperatorWriteAt: () => operatorWrites[operatorWrites.length - 1] ?? null,
    operatorWritesSince: (t) => operatorWrites.filter((at) => at >= t).length,
    enterLandedOn,
    queued: () => queue.length,
    get disposed() {
      return disposed
    }
  }
}
