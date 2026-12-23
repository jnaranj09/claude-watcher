// Spec 2026-12-22 "Main: Send", the room check: will the box still show both borders once the text
// is in it? On real claude captures at a phone's sizes (`__fixtures__/2.1/README.md`, "Phone
// sizes"), then the rule's edges on screens built by hand.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerminalMirror } from '../pty/terminalMirror'
import { boxTextMatches, readInputLine } from './inputLine'
import { fitsOnScreen } from './roomCheck'
import type { ScreenCell, ScreenRead } from './screenRead'

const SHORT = 'fix the login test'
const LONG = Array.from({ length: 80 }, (_, i) => `word${String(i).padStart(3, '0')} `)
  .join('')
  .slice(0, 500)
  .trimEnd()

async function capture(name: string, rows: number): Promise<ScreenRead> {
  const file = join(__dirname, '__fixtures__', '2.1', 'phone', `${name}-45x${rows}.bin`)
  const m = createTerminalMirror(45, rows, 500)
  m.write(readFileSync(file, 'utf8'))
  await new Promise<void>((done) => m.flush(done))
  const screen = m.readScreen()
  m.dispose()
  if (screen === null) throw new Error('no screen')
  return screen
}

/** Whether the reader finds exactly `text` in the box. */
function reads(screen: ScreenRead, text: string): boolean {
  const { line } = readInputLine(screen)
  return line.kind === 'draft' && boxTextMatches(line.text, text)
}

describe('fitsOnScreen on claude 2.1 captures, 45 columns', () => {
  it.each([12, 20, 40])('at %i rows an empty box has room for a short text', async (rows) => {
    for (const name of ['empty', 'placeholder']) {
      const screen = await capture(name, rows)
      expect(readInputLine(screen).line.kind).toBe('empty')
      expect(fitsOnScreen(screen, SHORT)).toBe(true)
    }
    expect(reads(await capture('short', rows), SHORT)).toBe(true)
  })

  it.each([
    { rows: 12, fits: false },
    { rows: 20, fits: false },
    { rows: 40, fits: true }
  ])('500 characters at $rows rows: $fits, as claude then draws it', async ({ rows, fits }) => {
    expect(LONG).toHaveLength(500)
    expect(fitsOnScreen(await capture('empty', rows), LONG)).toBe(fits)
    // The same session with the text pasted: the reader confirms it only where it fitted.
    expect(reads(await capture('long500', rows), LONG)).toBe(fits)
  })

  it('a footer one row shorter leaves room at 20 rows, and claude draws it there', async () => {
    // `empty` has the `ctrl+y` row under the box; a fresh session does not.
    expect(fitsOnScreen(await capture('placeholder', 20), LONG)).toBe(true)
    expect(reads(await capture('long500-fresh', 20), LONG)).toBe(true)
    expect(fitsOnScreen(await capture('placeholder', 12), LONG)).toBe(false)
  })

  it.each([12, 20, 40])('at %i rows a dialog is left to the send core', async (rows) => {
    const screen = await capture('permission-dialog', rows)
    expect(readInputLine(screen).line.kind).toBe('absent')
    expect(fitsOnScreen(screen, LONG)).toBe(true)
  })

  it('a box that already holds text is left to the send core', async () => {
    expect(fitsOnScreen(await capture('short', 12), LONG)).toBe(true)
  })
})

/** An empty input box, `below` footer rows under it and `blank` empty rows after them. */
function emptyBox(cols: number, height: number, below: number, blank: number): ScreenRead {
  const row = (text: string): ScreenCell[] =>
    Array.from(text.padEnd(cols).slice(0, cols), (ch) => ({ ch, dim: false }))
  const rows = [
    row('─'.repeat(cols)),
    row('❯ '),
    row('─'.repeat(cols)),
    ...Array.from({ length: below }, () => row('status')),
    ...Array.from({ length: blank }, () => row(''))
  ]
  while (rows.length < height) rows.unshift(row('above'))
  return {
    rows,
    cursorRow: rows.length - below - blank - 2,
    cursorCol: 2,
    cursorHidden: false,
    cols
  }
}

// 14 columns: a box row holds 10 characters.
describe('the room rule', () => {
  const words = (n: number): string => Array.from({ length: n }, () => 'abcdefghij').join(' ')

  it('needs the text rows, two borders, the rows below and one spare row', () => {
    // 3 rows of text + 3 + 2 below = 8.
    expect(fitsOnScreen(emptyBox(14, 8, 2, 0), words(3))).toBe(true)
    expect(fitsOnScreen(emptyBox(14, 8, 2, 0), words(4))).toBe(false)
  })

  it('does not count the blank rows at the bottom: claude grows into them', () => {
    expect(fitsOnScreen(emptyBox(14, 12, 2, 5), words(7))).toBe(true)
    expect(fitsOnScreen(emptyBox(14, 12, 2, 5), words(8))).toBe(false)
  })

  it('one row of text always fits', () => {
    expect(fitsOnScreen(emptyBox(14, 4, 1, 0), 'abcdefghij')).toBe(true)
  })

  it.each([
    { what: 'words that share a row', text: 'aaaa bbbbb', fits: true },
    { what: 'a word that moves to the next row', text: 'aaaa bbbbbb', fits: false },
    { what: 'spaces, which take columns too', text: 'aaaa   bbbbb', fits: false },
    { what: 'a longer word, cut', text: 'a'.repeat(11), fits: false },
    { what: '5 emoji, two columns each', text: '😀'.repeat(5), fits: true },
    { what: '6 emoji', text: '😀'.repeat(6), fits: false },
    { what: '5 CJK characters, two columns each', text: '漢'.repeat(5), fits: true },
    { what: '6 CJK characters', text: '漢'.repeat(6), fits: false },
    { what: '5 basic-plane emoji, two columns each', text: '✅⭐✅⭐✅', fits: true },
    { what: '6 basic-plane emoji', text: '✅⭐✅⭐✅⭐', fits: false },
    { what: '10 accented letters', text: 'é'.repeat(10), fits: true }
  ])('$what', ({ text, fits }) => {
    // Height 4 with 0 rows below: only a one-row text fits.
    expect(fitsOnScreen(emptyBox(14, 4, 0, 0), text)).toBe(fits)
  })

  // 15 columns: a box row holds 11, so five wide characters and one column left empty.
  it.each([
    { count: 10, fits: true },
    { count: 11, fits: false }
  ])('a long word of $count wide characters at an odd width: $fits', ({ count, fits }) => {
    // Height 5 with 0 rows below: two rows of text fit.
    expect(fitsOnScreen(emptyBox(15, 5, 0, 0), '漢'.repeat(count))).toBe(fits)
  })
})
