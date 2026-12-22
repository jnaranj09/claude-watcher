// Spec 2026-12-21 "The input-line reader", rules 1–5, on real claude 2.1 captures (S1–S8) replayed
// into a real headless mirror. What each capture is: `__fixtures__/2.1/README.md`.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerminalMirror } from '../pty/terminalMirror'
import { boxTextMatches, readInputLine, type InputLine } from './inputLine'
import type { ScreenCell, ScreenRead } from './screenRead'

async function readFixture(name: string): Promise<ScreenRead> {
  const bytes = readFileSync(join(__dirname, '__fixtures__', '2.1', `${name}.bin`), 'utf8')
  const m = createTerminalMirror(120, 40, 500)
  m.write(bytes)
  await new Promise<void>((done) => m.flush(done))
  const screen = m.readScreen()
  m.dispose()
  if (screen === null) throw new Error('no screen')
  return screen
}

/** The draft's text, or a value no expected text matches. */
function draftText(line: InputLine): string {
  return line.kind === 'draft' ? line.text : `<${line.kind}>`
}

describe('readInputLine on claude 2.1 captures', () => {
  it.each(['empty', 'placeholder', 'suggested-prompt', 'working-empty', 'marker-in-output'])(
    '%s reads as an empty box',
    async (name) => {
      expect(readInputLine(await readFixture(name))).toEqual({
        line: { kind: 'empty' },
        suggestionList: false
      })
    }
  )

  it.each([
    { name: 'draft', text: 'hello draft' },
    { name: 'multiline-draft', text: 'line oneline two' },
    { name: 'ours-pasted', text: '/pm claim 3' }
  ])('$name reads as a draft holding the drawn text', async ({ name, text }) => {
    const read = readInputLine(await readFixture(name))
    expect(read.suggestionList).toBe(false)
    expect(read.line.kind).toBe('draft')
    expect(boxTextMatches(draftText(read.line), text)).toBe(true)
  })

  it('a single-line draft keeps its own spaces', async () => {
    expect(readInputLine(await readFixture('draft')).line).toEqual({
      kind: 'draft',
      text: 'hello draft'
    })
  })

  it.each(['permission-dialog', 'shell-mode'])('%s reads as absent', async (name) => {
    expect(readInputLine(await readFixture(name))).toEqual({
      line: { kind: 'absent' },
      suggestionList: false
    })
  })

  it('a draft under an open dialog reads as a dialog', async () => {
    expect(readInputLine(await readFixture('dialog-with-draft'))).toEqual({
      line: { kind: 'dialog' },
      suggestionList: false
    })
  })

  it('a bare slash command shows a suggestion list', async () => {
    const read = readInputLine(await readFixture('slash-list'))
    expect(read.suggestionList).toBe(true)
    expect(read.line).toEqual({ kind: 'draft', text: '/cost' })
  })
})

// ── the rules on hand-built screens (edges the captures do not show) ─────────────────────────

const COLS = 12
function row(text: string, dimFrom = Number.POSITIVE_INFINITY): ScreenCell[] {
  const chars = [...text].slice(0, COLS)
  const cells = chars.map((ch, i) => ({ ch, dim: i >= dimFrom }))
  while (cells.length < COLS) cells.push({ ch: ' ', dim: false })
  return cells
}
const RULE = row('─'.repeat(COLS))
function screen(
  rows: ScreenCell[][],
  cursorRow: number,
  cursorCol = 2,
  cursorHidden = false
): ScreenRead {
  return { rows, cursorRow, cursorCol, cursorHidden, cols: COLS }
}

describe('readInputLine rules', () => {
  it('no box → absent', () => {
    expect(readInputLine(screen([row('hello'), row('')], 0)).line).toEqual({ kind: 'absent' })
  })

  it('a rule row that is not full width is no box border', () => {
    const half = row('─'.repeat(6))
    expect(readInputLine(screen([half, row('❯ hi'), half], 1)).line).toEqual({ kind: 'absent' })
  })

  it('a box row that starts neither with ❯ nor two spaces breaks the box', () => {
    expect(readInputLine(screen([RULE, row('❯ a'), row('x b'), RULE], 1)).line).toEqual({
      kind: 'absent'
    })
  })

  it('the lowest box wins', () => {
    const rows = [RULE, row('❯ old'), RULE, row('out'), RULE, row('❯ new'), RULE]
    expect(readInputLine(screen(rows, 5, 5)).line).toEqual({ kind: 'draft', text: 'new' })
  })

  it('a hidden cursor → absent', () => {
    expect(readInputLine(screen([RULE, row('❯ hi'), RULE], 1, 4, true)).line).toEqual({
      kind: 'absent'
    })
  })

  it('a cursor outside the box → absent', () => {
    expect(readInputLine(screen([RULE, row('❯ hi'), RULE, row('')], 3, 0)).line).toEqual({
      kind: 'absent'
    })
    expect(readInputLine(screen([RULE, row('❯ hi'), RULE], 1, 1)).line).toEqual({
      kind: 'absent'
    })
  })

  it('a marker in the 8 rows above the box → dialog, compared case-insensitively', () => {
    const w = 40
    const r = (t: string): ScreenCell[] => [...t.padEnd(w)].map((ch) => ({ ch, dim: false }))
    const rule = r('─'.repeat(w))
    const read = (above: string[]): string =>
      readInputLine({
        rows: [...above.map(r), rule, r('❯ x'), rule],
        cursorRow: above.length + 1,
        cursorCol: 3,
        cursorHidden: false,
        cols: w
      }).line.kind
    expect(read(['Esc to cancel'])).toBe('dialog')
    expect(read(['  Send or clear your message to answer'])).toBe('dialog')
    expect(read(['Esc to cancel', ...Array.from({ length: 7 }, () => '')])).toBe('dialog')
    // 9 rows up is claude's output, which may quote the words
    expect(read(['Esc to cancel', ...Array.from({ length: 8 }, () => '')])).toBe('draft')
  })

  it('dim text after ❯ is empty; a non-dim character among it is a draft', () => {
    expect(readInputLine(screen([RULE, row('❯ Try x', 2), RULE], 1)).line).toEqual({
      kind: 'empty'
    })
    expect(readInputLine(screen([RULE, row('❯ ab Try', 5), RULE], 1, 4)).line).toEqual({
      kind: 'draft',
      text: 'ab'
    })
  })

  it('R22: a typed space after ❯ (cursor past the prefix) is not empty', () => {
    expect(readInputLine(screen([RULE, row('❯  '), RULE], 1, 3)).line).toEqual({
      kind: 'draft',
      text: ''
    })
  })

  it('R22: a two-row blank box (Shift+Enter) is not empty', () => {
    expect(readInputLine(screen([RULE, row('❯ '), row('  '), RULE], 2, 2)).line.kind).toBe('draft')
    expect(readInputLine(screen([RULE, row('❯ '), row('  '), RULE], 1, 2)).line.kind).toBe('draft')
  })

  it('R22: a dim label with the cursor after it is a draft holding the label', () => {
    expect(readInputLine(screen([RULE, row('❯ [Pasted]', 2), RULE], 1, 10)).line).toEqual({
      kind: 'draft',
      text: '[Pasted]'
    })
  })

  it('suggestionList needs spaces then ❯ / right under the lower border', () => {
    const base = [RULE, row('❯ /cost'), RULE]
    expect(readInputLine(screen([...base, row('  ❯ /usage')], 1, 7)).suggestionList).toBe(true)
    expect(readInputLine(screen([...base, row('❯ /usage')], 1, 7)).suggestionList).toBe(false)
    expect(readInputLine(screen([...base, row('  ❯ usage')], 1, 7)).suggestionList).toBe(false)
    expect(readInputLine(screen(base, 1, 7)).suggestionList).toBe(false)
  })
})

describe('boxTextMatches', () => {
  it('compares with all whitespace removed', () => {
    expect(boxTextMatches('line one\nline two', 'line oneline two')).toBe(true)
    expect(boxTextMatches(' a b ', 'ab')).toBe(true)
    expect(boxTextMatches('ab', 'abc')).toBe(false)
    expect(boxTextMatches('', '   ')).toBe(true)
  })
})
