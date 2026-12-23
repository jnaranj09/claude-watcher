// Stop (spec 2026-12-22 "Main: Stop", M3): one Esc or nothing, decided again in the screen read's
// callback. The screens are the fake claude's and one real capture of a permission dialog.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTerminalMirror } from '../pty/terminalMirror'
import type { GuardedSendCard } from './guardedSend'
import type { ScreenRead } from './screenRead'
import { STOP_WINDOW_MS, createStopTurn, type StopTurnDeps } from './stopTurn'
import { createFakeClaude } from './test/fakeClaude'

const T = 'term-1'
const NOW = 100_000

function fakeScreen(opts: { paste?: string; dialog?: boolean } = {}): ScreenRead {
  const fake = createFakeClaude()
  if (opts.dialog) fake.openDialog()
  if (opts.paste !== undefined) fake.write(`\x1b[200~${opts.paste}\x1b[201~`)
  while (fake.step());
  fake.draw()
  return fake.screen()
}

/** A real permission prompt: no input box, the cursor hidden. */
async function permissionDialog(): Promise<ScreenRead> {
  const mirror = createTerminalMirror(100, 30, 500)
  mirror.write(
    readFileSync(join(__dirname, '__fixtures__', '2.1', 'permission-dialog.bin'), 'utf8')
  )
  await new Promise<void>((done) => mirror.flush(done))
  const screen = mirror.readScreen()
  mirror.dispose()
  if (screen === null) throw new Error('no screen')
  return screen
}

interface World {
  card: GuardedSendCard | null
  screen: ScreenRead | null
  lastWrite: number | null
  writes: Array<[string, string]>
  logs: string[]
  /** Reads held back until `answer`. */
  reads: Array<() => void>
  answer: () => void
  deps: StopTurnDeps
}

/** A `Working` card over a box holding a draft; reads answer at once unless `hold`. */
function world(opts: { hold?: boolean } = {}): World {
  const w: World = {
    card: { scripted: false, status: 'Working', questionOpen: false },
    screen: fakeScreen({ paste: 'half typed' }),
    lastWrite: null,
    writes: [],
    logs: [],
    reads: [],
    answer: () => {
      for (const read of w.reads.splice(0)) read()
    },
    deps: {
      card: (id) => (id === T ? w.card : null),
      readScreen: (_id, cb) => {
        if (opts.hold) w.reads.push(() => cb(w.screen))
        else cb(w.screen)
      },
      lastOperatorWriteAt: () => w.lastWrite,
      input: (id, data) => {
        w.writes.push([id, data])
        w.lastWrite = NOW // main's key observer records the Esc as an operator write
        return true
      },
      now: () => NOW,
      log: (line) => w.logs.push(line)
    }
  }
  return w
}

const line = (code: string): string => `[claude-watcher][send] code=${code} session=${T}`

async function expectRefusal(w: World, code: string, logged = line(code)): Promise<void> {
  const pending = createStopTurn(w.deps).stop(T)
  w.answer()
  expect(await pending).toEqual({ ok: false, code })
  expect(w.writes).toEqual([])
  expect(w.logs).toEqual([logged])
}

describe('createStopTurn', () => {
  it('writes one Esc on a Working card and keeps quiet', async () => {
    const w = world()
    expect(await createStopTurn(w.deps).stop(T)).toEqual({ ok: true })
    expect(w.writes).toEqual([[T, '\x1b']])
    expect(w.logs).toEqual([])
  })

  it('goes on with an empty box', async () => {
    const w = world()
    w.screen = fakeScreen()
    expect(await createStopTurn(w.deps).stop(T)).toEqual({ ok: true })
    expect(w.writes).toHaveLength(1)
  })

  // A form, a menu row or a subagent's view may draw no box and still show the cursor.
  it('no box, the cursor shown, is stop_menu_open', async () => {
    const w = world()
    w.screen = { ...fakeScreen(), rows: [] }
    await expectRefusal(w, 'stop_menu_open')
  })

  it('no card on the terminal is session_not_live, with no read and no id logged', async () => {
    const w = world({ hold: true })
    w.card = null
    await expectRefusal(w, 'session_not_live', '[claude-watcher][send] code=session_not_live')
    expect(w.reads).toEqual([])
  })

  it.each(['WaitingForInput', 'YourTurn', 'NeedsPermission', 'Connecting'])(
    'a %s card is not_working',
    async (status) => {
      const w = world()
      w.card = { scripted: false, status, questionOpen: false }
      await expectRefusal(w, 'not_working')
    }
  )

  it('a Working card with a question open is not_working', async () => {
    const w = world()
    w.card = { scripted: false, status: 'Working', questionOpen: true }
    await expectRefusal(w, 'not_working')
  })

  it('an operator write under the window is stop_recent', async () => {
    const w = world()
    w.lastWrite = NOW - STOP_WINDOW_MS + 1
    await expectRefusal(w, 'stop_recent')
  })

  it('an operator write exactly the window ago is not recent', async () => {
    const w = world()
    w.lastWrite = NOW - STOP_WINDOW_MS
    expect(await createStopTurn(w.deps).stop(T)).toEqual({ ok: true })
  })

  it('a suggestion list is stop_menu_open', async () => {
    const w = world()
    w.screen = fakeScreen({ paste: '/cost' })
    await expectRefusal(w, 'stop_menu_open')
  })

  it('a dialog over a draft box is stop_menu_open', async () => {
    const w = world()
    w.screen = fakeScreen({ paste: 'half typed', dialog: true })
    await expectRefusal(w, 'stop_menu_open')
  })

  it('a permission prompt, which draws no box, is stop_menu_open', async () => {
    const w = world()
    w.screen = await permissionDialog()
    await expectRefusal(w, 'stop_menu_open')
  })

  it('a gone mirror is session_not_live', async () => {
    const w = world()
    w.screen = null
    await expectRefusal(w, 'session_not_live')
  })

  it.each<{ what: string; change: (w: World) => void; code: string }>([
    { what: 'the card is gone', change: (w) => (w.card = null), code: 'session_not_live' },
    {
      what: 'the turn ended',
      change: (w) => (w.card = { scripted: false, status: 'YourTurn', questionOpen: false }),
      code: 'not_working'
    },
    { what: 'the operator typed', change: (w) => (w.lastWrite = NOW), code: 'stop_recent' }
  ])('checks again in the read: $what', async ({ change, code }) => {
    const w = world({ hold: true })
    const pending = createStopTurn(w.deps).stop(T)
    change(w)
    w.answer()
    expect(await pending).toEqual({ ok: false, code })
    expect(w.writes).toEqual([])
  })

  it('a forged id no card holds is in no log line', async () => {
    const w = world()
    await createStopTurn(w.deps).stop('x\nFORGED code=ok')
    expect(w.logs).toEqual(['[claude-watcher][send] code=session_not_live'])
  })

  it('a write the terminal refuses is session_not_live', async () => {
    const w = world()
    w.deps.input = () => false
    expect(await createStopTurn(w.deps).stop(T)).toEqual({ ok: false, code: 'session_not_live' })
  })

  it('two taps before the first read answers write one Esc', async () => {
    const w = world({ hold: true })
    const stop = createStopTurn(w.deps)
    const taps = [stop.stop(T), stop.stop(T)]
    w.answer()
    expect(await Promise.all(taps)).toEqual([{ ok: true }, { ok: false, code: 'stop_recent' }])
    expect(w.writes).toHaveLength(1)
  })

  const boom = (): never => {
    throw new Error('boom')
  }

  it.each(['card', 'readScreen', 'lastOperatorWriteAt', 'input', 'now'] as const)(
    'a throwing %s answers session_not_live and logs stop_internal_error',
    async (dep) => {
      const w = world()
      w.lastWrite = 0 // so `now` is asked for
      w.deps[dep] = boom
      expect(await createStopTurn(w.deps).stop(T)).toEqual({ ok: false, code: 'session_not_live' })
      expect(w.logs).toContain(line('stop_internal_error'))
      expect(w.writes).toEqual([])
    }
  )

  it('a dep that throws inside the read callback stays inside it', async () => {
    const w = world({ hold: true })
    const pending = createStopTurn(w.deps).stop(T)
    w.deps.input = boom
    expect(w.answer).not.toThrow()
    expect(await pending).toEqual({ ok: false, code: 'session_not_live' })
    expect(w.logs).toContain(line('stop_internal_error'))
  })

  it.each([
    { what: 'a refusal', status: 'YourTurn', result: { ok: false, code: 'not_working' } },
    { what: 'a stop', status: 'Working', result: { ok: true } }
  ])('a throwing log never changes the answer of $what', async ({ status, result }) => {
    const w = world({ hold: true })
    w.card = { scripted: false, status, questionOpen: false }
    w.deps.log = boom
    const pending = createStopTurn(w.deps).stop(T)
    expect(w.answer).not.toThrow()
    expect(await pending).toEqual(result)
  })

  it('a throwing log on a refusal decided in the read stays inside the callback', async () => {
    const w = world({ hold: true })
    w.deps.log = boom
    const pending = createStopTurn(w.deps).stop(T)
    w.screen = fakeScreen({ paste: '/cost' })
    expect(w.answer).not.toThrow()
    expect(await pending).toEqual({ ok: false, code: 'stop_menu_open' })
  })
})
