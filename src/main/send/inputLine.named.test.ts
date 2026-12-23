// The box of a named session: claude 2.1 draws the name in the top border (`──── my-session ─`)
// and every launch passes `-n`. On real captures (`__fixtures__/2.1/README.md`, "Named
// sessions"), then the rows that only look like such a border, on screens built by hand.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerminalMirror } from '../pty/terminalMirror'
import { boxTextMatches, findBox, readInputLine } from './inputLine'
import { fitsOnScreen } from './roomCheck'
import type { ScreenCell, ScreenRead } from './screenRead'

const LONG = Array.from({ length: 80 }, (_, i) => `word${String(i).padStart(3, '0')} `)
  .join('')
  .slice(0, 500)
  .trimEnd()

async function capture(name: string): Promise<ScreenRead> {
  const [, cols, rows] = /-(\d+)x(\d+)$/.exec(name) ?? []
  const m = createTerminalMirror(Number(cols), Number(rows), 500)
  m.write(readFileSync(join(__dirname, '__fixtures__', '2.1', 'named', `${name}.bin`), 'utf8'))
  await new Promise<void>((done) => m.flush(done))
  const screen = m.readScreen()
  m.dispose()
  if (screen === null) throw new Error('no screen')
  return screen
}

const rowText = (screen: ScreenRead, y: number): string =>
  (screen.rows[y] ?? []).map((c) => c.ch).join('')

/** `short`: `my-session`; `long`: 60 characters; `emoji`: `fix ─ login 🚀`. */
const SESSIONS = ['short', 'long', 'emoji'].flatMap((name) =>
  ['120x40', '54x43'].map((size) => ({ name, size }))
)

describe('readInputLine on named claude 2.1 captures', () => {
  it.each(SESSIONS)('$name $size: an empty box', async ({ name, size }) => {
    for (const shot of ['empty', 'working-empty']) {
      const screen = await capture(`${name}-${shot}-${size}`)
      expect(readInputLine(screen).line).toEqual({ kind: 'empty' })
    }
  })

  it.each(SESSIONS)('$name $size: a draft with its exact text', async ({ name, size }) => {
    const screen = await capture(`${name}-short-${size}`)
    expect(readInputLine(screen).line).toEqual({ kind: 'draft', text: 'hello there' })
  })

  it.each(SESSIONS)('$name $size: a draft under a dialog', async ({ name, size }) => {
    const screen = await capture(`${name}-dialog-with-draft-${size}`)
    expect(readInputLine(screen).line).toEqual({ kind: 'dialog' })
  })

  // The dialog's last row is a named rule under `❯ 1. Yes`.
  it.each(SESSIONS)('$name $size: a permission dialog has no box', async ({ name, size }) => {
    const screen = await capture(`${name}-permission-dialog-${size}`)
    expect(findBox(screen)).toBeNull()
    expect(readInputLine(screen).line).toEqual({ kind: 'absent' })
  })

  it.each(['short', 'long', 'emoji'])('%s: 500 characters at 54 columns', async (name) => {
    const { line } = readInputLine(await capture(`${name}-long500-54x43`))
    expect(line.kind).toBe('draft')
    expect(boxTextMatches(line.kind === 'draft' ? line.text : '', LONG)).toBe(true)
  })

  // The `─` run on the left shrinks as the name grows: one, none, then the name is cut with `…`.
  it.each([
    { name: 'onedash', starts: '─ n' },
    { name: 'nodash', starts: ' n' },
    { name: 'widecut', starts: ' 🚀' }
  ])('$name: the name fills the border', async ({ name, starts }) => {
    const screen = await capture(`${name}-empty-54x20`)
    const [top] = findBox(screen) ?? [-1]
    expect(rowText(screen, top).startsWith(starts)).toBe(true)
    expect(readInputLine(screen).line).toEqual({ kind: 'empty' })
  })

  it.each(SESSIONS)('$name $size: the room check measures the box', async ({ name, size }) => {
    const screen = await capture(`${name}-empty-${size}`)
    expect(findBox(screen)).not.toBeNull()
    expect(fitsOnScreen(screen, LONG)).toBe(true)
    expect(fitsOnScreen(screen, 'word '.repeat(1500))).toBe(false)
  })
})

// ── rows that are not the box's top border ──────────────────────────────────────────────────

const COLS = 20
function row(text: string): ScreenCell[] {
  return Array.from(text.padEnd(COLS), (ch) => ({ ch, dim: false }))
}
const FULL = row('─'.repeat(COLS))
const NAMED = row('───────────── name ─')
const textOf = (cells: ScreenCell[]): string => cells.map((c) => c.ch).join('')
function read(rows: ScreenCell[][], cursorRow: number): ReturnType<typeof readInputLine>['line'] {
  return readInputLine({ rows, cursorRow, cursorCol: 2, cursorHidden: false, cols: COLS }).line
}

describe('a named border', () => {
  it('tops a box', () => {
    expect(read([NAMED, row('❯ hi'), FULL], 1)).toEqual({ kind: 'draft', text: 'hi' })
  })

  it('with no ❯ row under it is no box', () => {
    expect(read([NAMED, row('hello'), FULL], 1)).toEqual({ kind: 'absent' })
    expect(read([NAMED, row('  hello'), FULL], 1)).toEqual({ kind: 'absent' })
    expect(read([NAMED, FULL, row('')], 1)).toEqual({ kind: 'absent' })
  })

  it('is never the bottom border', () => {
    expect(read([FULL, row('❯ hi'), NAMED], 1)).toEqual({ kind: 'absent' })
    expect(read([NAMED, row('❯ hi'), NAMED], 1)).toEqual({ kind: 'absent' })
  })

  it.each([
    'x──────────── name ─',
    '──────────────name ─',
    '───────────── name──',
    '──────────── name ──',
    '──────────── name ─ ',
    '──────────── name ─x',
    '────────────────── ─',
    '  ─────────── name ─',
    '  a line that ends ─',
    '─┬─────────── name ─',
    '└──────────────────┘',
    '──── name ─         '
  ])('"%s" is not one', (text) => {
    expect(text).toHaveLength(COLS)
    expect(read([row(text), row('❯ hi'), FULL], 1)).toEqual({ kind: 'absent' })
  })

  it('a table and a box in the output above do not move the box', () => {
    const above = [
      row('  ┌────────┬───────┐'),
      row('  ├────────┼───────┤'),
      row('  └────────┴───────┘'),
      FULL,
      row('❯ old'),
      NAMED,
      row('  output')
    ]
    expect(above.slice(0, 3).map(textOf)).toEqual([
      expect.stringMatching(/┐$/),
      expect.stringMatching(/┤$/),
      expect.stringMatching(/┘$/)
    ])
    const rows = [...above, NAMED, row('❯ new'), FULL]
    expect(read(rows, above.length + 1)).toEqual({ kind: 'draft', text: 'new' })
  })

  it('a second named border higher up loses to the box', () => {
    const rows = [NAMED, row('❯ old'), row('  output'), NAMED, row('❯ new'), FULL]
    expect(read(rows, 4)).toEqual({ kind: 'draft', text: 'new' })
  })

  // Each row is as wide as the screen and ends like a border: only its prefix keeps it a box row.
  it("a draft's own rows are never a border", () => {
    const drawn = ['❯ ────────────── x ─', '  ────────────── x ─', '  a cut name here… ─']
    expect(drawn.map((text) => text.length)).toEqual([COLS, COLS, COLS])
    expect(read([NAMED, ...drawn.map(row), FULL], 1)).toEqual({
      kind: 'draft',
      text: '────────────── x ─\n────────────── x ─\na cut name here… ─'
    })
  })
})
