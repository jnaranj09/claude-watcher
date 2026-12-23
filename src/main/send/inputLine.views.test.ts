// claude's other views, on real captures (`__fixtures__/2.1/README.md`, "Other views"): a
// subagent's view and the agent view draw an input box like the session's own, and a text sent
// there goes to the subagent or starts a new session. Neither may read `empty`. The trust question
// draws no box, and neither do an MCP server's input form and claude's own question menu.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerminalMirror } from '../pty/terminalMirror'
import { findBox, readInputLine } from './inputLine'
import type { ScreenCell, ScreenRead } from './screenRead'

async function capture(name: string): Promise<ScreenRead> {
  const [, cols, rows] = /-(\d+)x(\d+)$/.exec(name) ?? []
  const m = createTerminalMirror(Number(cols), Number(rows), 500)
  m.write(readFileSync(join(__dirname, '__fixtures__', '2.1', 'views', `${name}.bin`), 'utf8'))
  await new Promise<void>((done) => m.flush(done))
  const screen = m.readScreen()
  m.dispose()
  if (screen === null) throw new Error('no screen')
  return screen
}

const SIZES = ['120x40', '54x43']

/** The capture draws a box and shows its cursor inside it, as the session's own box does. */
function expectBoxTakingKeys(screen: ScreenRead): void {
  const [top, bottom] = findBox(screen) ?? [-1, -1]
  expect(screen.cursorHidden).toBe(false)
  expect(screen.cursorRow).toBeGreaterThan(top)
  expect(screen.cursorRow).toBeLessThan(bottom)
}

describe("claude's other views", () => {
  it.each(SIZES)("a subagent's view at %s is not the session box", async (size) => {
    const screen = await capture(`subagent-view-${size}`)
    expectBoxTakingKeys(screen)
    expect(readInputLine(screen).line).toEqual({ kind: 'absent' })
  })

  // Its placeholder is grey, not dim, so it already reads as a text in the box.
  it.each(SIZES)('the agent view at %s never reads empty', async (size) => {
    const screen = await capture(`agents-view-${size}`)
    expectBoxTakingKeys(screen)
    expect(readInputLine(screen).line).toEqual({
      kind: 'draft',
      text: 'describe a task for a new session'
    })
  })

  // An MCP server's input form (fields, enum, buttons) and its link form take the keys themselves.
  it.each([
    'form-open-120x40',
    'form-open-54x43',
    'form-typed-120x40',
    'form-typed-54x43',
    'form-enum-120x40',
    'form-enum-open-120x40',
    'form-buttons-120x40',
    'form-late-cleared-120x40',
    'url-open-120x40',
    'url-open-54x43'
  ])('an elicitation (%s) has no box', async (name) => {
    const screen = await capture(`elicit-${name}`)
    expect(findBox(screen)).toBeNull()
    expect(readInputLine(screen).line).toEqual({ kind: 'absent' })
  })

  it.each(['form', 'url'].flatMap((kind) => SIZES.map((size) => `${kind}-late-draft-${size}`)))(
    'a draft typed before the elicitation arrived stays under it, as a dialog (%s)',
    async (name) => {
      const screen = await capture(`elicit-${name}`)
      expect(readInputLine(screen).line).toEqual({ kind: 'dialog' })
    }
  )

  // The menu itself, its free-text row focused, and a text typed in that row.
  it.each(['menu', 'other', 'typed'].flatMap((v) => SIZES.map((size) => `${v}-${size}`)))(
    "claude's question menu (%s) has no box",
    async (name) => {
      const screen = await capture(`question-${name}`)
      expect(findBox(screen)).toBeNull()
      expect(readInputLine(screen).line).toEqual({ kind: 'absent' })
    }
  )

  it.each(SIZES)('the trust question at %s has no box', async (size) => {
    const screen = await capture(`trust-${size}`)
    expect(findBox(screen)).toBeNull()
    expect(readInputLine(screen).line).toEqual({ kind: 'absent' })
  })
})

const COLS = 44
function row(text: string, dim: boolean): ScreenCell[] {
  return Array.from(text.padEnd(COLS), (ch, i) => ({ ch, dim: dim && i >= 2 }))
}
const RULE = row('─'.repeat(COLS), false)
function read(text: string, dim: boolean): string {
  const rows = [RULE, row(`❯ ${text}`, dim), RULE]
  return readInputLine({ rows, cursorRow: 1, cursorCol: 2, cursorHidden: false, cols: COLS }).line
    .kind
}

describe("a subagent view's placeholder", () => {
  it.each(['Message @general-purpose…', 'Message @reviewer…'])('dim "%s" is absent', (text) => {
    expect(read(text, true)).toBe('absent')
  })

  // A suggested prompt of claude's is dim too: one that starts like this is refused. Accepted,
  // because a narrower rule could miss a subagent's view.
  it('a dim suggestion that starts with the same words is absent too', () => {
    expect(read('Message @bob about the failing test', true)).toBe('absent')
  })

  it('the same words typed by the operator are a draft', () => {
    expect(read('Message @bob about it', false)).toBe('draft')
  })

  it.each(['Try "Message @bob"', 'Message the team'])('dim "%s" stays empty', (text) => {
    expect(read(text, true)).toBe('empty')
  })
})
