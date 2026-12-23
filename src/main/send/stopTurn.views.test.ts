// Stop on real claude captures (`__fixtures__/2.1/README.md`), on a `Working` card: no Esc goes to
// a form, a question menu, a subagent's view, the agent view or any other screen that is not
// claude's own input box; a Working screen is stopped.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTerminalMirror } from '../pty/terminalMirror'
import type { ScreenRead } from './screenRead'
import { createStopTurn } from './stopTurn'

const FIXTURES = join(__dirname, '__fixtures__', '2.1')
const captures = (folder: string, pattern: RegExp): string[] =>
  readdirSync(join(FIXTURES, folder))
    .filter((name) => pattern.test(name))
    .map((name) => join(folder, name))

/** A capture with no size in its name is 120x40. */
async function screenOf(file: string): Promise<ScreenRead> {
  const [, cols, rows] = /-(\d+)x(\d+)\.bin$/.exec(file) ?? [null, '120', '40']
  const mirror = createTerminalMirror(Number(cols), Number(rows), 500)
  mirror.write(readFileSync(join(FIXTURES, file), 'utf8'))
  await new Promise<void>((done) => mirror.flush(done))
  const screen = mirror.readScreen()
  mirror.dispose()
  if (screen === null) throw new Error('no screen')
  return screen
}

async function stopOn(screen: ScreenRead): Promise<{ result: unknown; writes: string[] }> {
  const writes: string[] = []
  const turn = createStopTurn({
    card: () => ({ scripted: false, status: 'Working', questionOpen: false }),
    readScreen: (_id, cb) => cb(screen),
    lastOperatorWriteAt: () => null,
    input: (_id, data) => writes.push(data) > 0,
    now: () => 100_000,
    log: () => undefined
  })
  return { result: await turn.stop('term-1'), writes }
}

const OTHER_VIEWS = captures('views', /\.bin$/)
const WORKING = [
  ...captures('.', /^working-empty\.bin$/),
  ...captures('named', /-working-empty-\d+x\d+\.bin$/)
]

describe('Stop on claude captures', () => {
  it('replays both sets', () => {
    expect(OTHER_VIEWS.length).toBeGreaterThanOrEqual(26)
    expect(WORKING.length).toBeGreaterThanOrEqual(7)
  })

  it.each(OTHER_VIEWS)('writes nothing on %s', async (file) => {
    expect(await stopOn(await screenOf(file))).toEqual({
      result: { ok: false, code: 'stop_menu_open' },
      writes: []
    })
  })

  it("the agent view's placeholder words typed as a draft are no agent view", async () => {
    const file = OTHER_VIEWS.find((name) => name.includes('agents-view')) ?? ''
    const screen = await screenOf(file)
    const typed = { ...screen, cursorCol: screen.cursorCol + 5 }
    expect(await stopOn(typed)).toEqual({ result: { ok: true }, writes: ['\x1b'] })
  })

  it.each(WORKING)('stops a Working claude on %s', async (file) => {
    expect(await stopOn(await screenOf(file))).toEqual({ result: { ok: true }, writes: ['\x1b'] })
  })
})
