// A new claude session keeps the status `Connecting` until its first prompt: claude sends no hook
// before that (session-engine.md, ST-7). The phone's door (`operator`) therefore sends into it, on
// the screen's word; the API and MCP door (`scripted`) does not.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerminalMirror } from '../pty/terminalMirror'
import { createGuardedSend, type GuardedSendDeps, type SendDoor } from './guardedSend'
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

describe('guarded send into a new session (`Connecting`)', () => {
  it("the operator's door sends into an empty box", async () => {
    const r = rig('Connecting')
    expect(await send(r.deps, 'operator')).toEqual({ ok: true })
    expect(r.writes).toEqual([PASTE, '\r'])
  })

  it('the scripted door does not, even into a Scripted card', async () => {
    const r = rig('Connecting')
    expect(await send(r.deps, 'scripted')).toEqual({ ok: false, code: 'input_not_ready' })
    expect(r.writes).toEqual([])
  })

  it.each(['NeedsPermission', 'NeedsAttention', 'Odd'])(
    "the operator's door refuses %s",
    async (status) => {
      const r = rig(status)
      expect(await send(r.deps, 'operator')).toEqual({ ok: false, code: 'input_not_ready' })
      expect(r.writes).toEqual([])
    }
  )

  it('the trust question on screen: nothing is written', async () => {
    const m = createTerminalMirror(54, 43, 500)
    const file = join(__dirname, '__fixtures__', '2.1', 'views', 'trust-54x43.bin')
    m.write(readFileSync(file, 'utf8'))
    await new Promise<void>((done) => m.flush(done))
    const trust = m.readScreen() as ScreenRead
    m.dispose()
    const r = rig('Connecting')
    r.deps.readScreen = (_id, cb) => cb(trust)
    expect(await send(r.deps, 'operator')).toEqual({ ok: false, code: 'input_not_ready' })
    expect(r.writes).toEqual([])
  })

  // The card is read again inside the paste's read and before Enter, by the same door's list.
  it.each([
    { door: 'operator', later: 'Connecting', writes: [PASTE, '\r'] },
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
