// The statuses the phone's door (`operator`) takes beyond the API and MCP door (`scripted`, ADR
// 0006): `Connecting`, which a new session keeps until its first prompt (claude sends no hook before
// that, session-engine.md ST-7), and `NeedsAttention`, where claude asked something in its answer.
// The second also means an MCP server's input form, so there the screen read is what refuses.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerminalMirror } from '../pty/terminalMirror'
import { createGuardedSend, type GuardedSendDeps, type SendDoor } from './guardedSend'
import { readInputLine } from './inputLine'
import type { ScreenRead } from './screenRead'
import { createFakeClaude } from './test/fakeClaude'
import { RIG_TERMINAL, stillCardDeps } from './test/coreRig'

const TEXT = 'claim 3'
const PASTE = `\x1b[200~${TEXT}\x1b[201~`

/** A fake claude that takes what is written, behind a card whose status the test sets. */
function rig(status: string): {
  deps: GuardedSendDeps
  writes: string[]
  card: { scripted: boolean; status: string; questionOpen: boolean }
} {
  const fake = createFakeClaude()
  const writes: string[] = []
  const card = { scripted: true, status, questionOpen: false }
  const deps: GuardedSendDeps = {
    ...stillCardDeps({ scripted: true, status }),
    card: () => card,
    readScreen: (_id, cb) => cb(fake.screen()),
    write: (_id, data) => {
      writes.push(data)
      fake.write(data)
      while (fake.step());
      fake.draw()
      return true
    }
  }
  return { deps, writes, card }
}

async function send(
  deps: GuardedSendDeps,
  door: SendDoor
): Promise<{ ok: boolean; code?: string }> {
  const core = createGuardedSend(deps)
  const result = await core.send(RIG_TERMINAL, TEXT, door)
  core.dispose()
  return result
}

/** A real capture as the screen the core reads (`__fixtures__/2.1/README.md`, "Other views"). */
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

describe("the statuses only the operator's door takes", () => {
  it.each(['Connecting', 'NeedsAttention'])('%s: it sends into an empty box', async (status) => {
    const r = rig(status)
    expect(await send(r.deps, 'operator')).toEqual({ ok: true })
    expect(r.writes).toEqual([PASTE, '\r'])
  })

  it.each(['Connecting', 'NeedsAttention'])(
    '%s: the scripted door does not, even into a Scripted card',
    async (status) => {
      const r = rig(status)
      expect(await send(r.deps, 'scripted')).toEqual({ ok: false, code: 'input_not_ready' })
      expect(r.writes).toEqual([])
    }
  )

  it.each(['NeedsPermission', 'Odd'])("the operator's door refuses %s", async (status) => {
    const r = rig(status)
    expect(await send(r.deps, 'operator')).toEqual({ ok: false, code: 'input_not_ready' })
    expect(r.writes).toEqual([])
  })

  it.each(['Connecting', 'NeedsAttention'])(
    "%s with claude's question menu open: nothing is written",
    async (status) => {
      const r = rig(status)
      r.card.questionOpen = true
      expect(await send(r.deps, 'operator')).toEqual({ ok: false, code: 'input_not_ready' })
      expect(r.writes).toEqual([])
    }
  )

  it.each([
    { status: 'Connecting', name: 'trust-54x43' },
    { status: 'NeedsAttention', name: 'elicit-form-open-120x40' },
    { status: 'NeedsAttention', name: 'elicit-form-open-54x43' },
    { status: 'NeedsAttention', name: 'elicit-form-typed-120x40' },
    { status: 'NeedsAttention', name: 'elicit-form-typed-54x43' },
    { status: 'NeedsAttention', name: 'elicit-form-enum-120x40' },
    { status: 'NeedsAttention', name: 'elicit-form-enum-open-120x40' },
    { status: 'NeedsAttention', name: 'elicit-form-buttons-120x40' },
    { status: 'NeedsAttention', name: 'elicit-form-late-cleared-120x40' },
    { status: 'NeedsAttention', name: 'elicit-url-open-120x40' },
    { status: 'NeedsAttention', name: 'elicit-url-open-54x43' },
    // claude's question menu with `questionOpen` false, as when main lost track of it.
    { status: 'NeedsAttention', name: 'question-menu-120x40' },
    { status: 'NeedsAttention', name: 'question-menu-54x43' },
    { status: 'NeedsAttention', name: 'question-other-120x40' },
    { status: 'NeedsAttention', name: 'question-other-54x43' },
    { status: 'NeedsAttention', name: 'question-typed-120x40' },
    { status: 'NeedsAttention', name: 'question-typed-54x43' }
  ])('$status with $name on screen: nothing is written', async ({ status, name }) => {
    const screen = await capture(name)
    const r = rig(status)
    r.deps.readScreen = (_id, cb) => cb(screen)
    expect(await send(r.deps, 'operator')).toEqual({ ok: false, code: 'input_not_ready' })
    expect(r.writes).toEqual([])
  })

  it.each([
    'elicit-form-late-draft-120x40',
    'elicit-form-late-draft-54x43',
    'elicit-url-late-draft-120x40',
    'elicit-url-late-draft-54x43'
  ])('%s, over a box that holds a draft: nothing is written', async (name) => {
    const screen = await capture(name)
    expect(readInputLine(screen).line).toEqual({ kind: 'dialog' })
    const r = rig('NeedsAttention')
    r.deps.readScreen = (_id, cb) => cb(screen)
    expect(await send(r.deps, 'operator')).toEqual({ ok: false, code: 'input_not_ready' })
    expect(r.writes).toEqual([])
  })

  // The card is read again inside the paste's read and before Enter, by the same door's list.
  it.each([
    { door: 'operator', later: 'Connecting', writes: [PASTE, '\r'] },
    { door: 'operator', later: 'NeedsAttention', writes: [PASTE, '\r'] },
    { door: 'operator', later: 'NeedsPermission', writes: [] },
    { door: 'scripted', later: 'Connecting', writes: [] }
  ] as const)('$door, $later by the time of the paste', async ({ door, later, writes }) => {
    const r = rig('WaitingForInput')
    const read = r.deps.readScreen
    r.deps.readScreen = (id, cb) => {
      if (r.writes.length === 0) r.card.status = later
      read(id, cb)
    }
    await send(r.deps, door)
    expect(r.writes).toEqual(writes)
  })

  it.each([
    { door: 'operator', later: 'Connecting', writes: [PASTE, '\r'] },
    { door: 'operator', later: 'NeedsAttention', writes: [PASTE, '\r'] },
    { door: 'operator', later: 'NeedsPermission', writes: [PASTE, '\x15'] },
    { door: 'scripted', later: 'Connecting', writes: [PASTE, '\x15'] }
  ] as const)('$door, $later by the time of Enter', async ({ door, later, writes }) => {
    const r = rig('WaitingForInput')
    const write = r.deps.write
    r.deps.write = (id, data) => {
      r.card.status = later
      return write(id, data)
    }
    await send(r.deps, door)
    expect(r.writes).toEqual(writes)
  })
})

describe('the id in a refusal log line', () => {
  it('a card lookup that throws is our bug, not an unknown id: the line keeps the id', async () => {
    const logs: string[] = []
    const { deps } = rig('Working')
    const broken = (): never => {
      throw new Error('hub')
    }
    const core = createGuardedSend({ ...deps, card: broken, log: (line) => logs.push(line) })
    await core.send(RIG_TERMINAL, TEXT, 'operator')
    core.dispose()
    expect(logs).toEqual(
      ['send_internal_error', 'session_not_live'].map(
        (code) => `[claude-watcher][send] code=${code} session=${RIG_TERMINAL}`
      )
    )
  })
})
