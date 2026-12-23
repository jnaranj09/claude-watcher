// The phone's door on main's send adapter (spec 2026-12-22 "Main: Send", ADR 0006):
// `sendFromPhone` takes any card, `Scripted` or not, refuses a text that would not fit on the screen
// (`input_no_room`) with no write, and shares the one core with `sendToSession`.
import { describe, expect, it } from 'vitest'
import type { Session } from '../../shared/schemas/session'
import type { ScreenRead } from './screenRead'
import { createSendWiring, type SendWiring, type SendWiringDeps } from './sendWiring'
import { fastClock } from './test/coreRig'
import { createFakeClaude } from './test/fakeClaude'

const SESSION = 'aaaaaaaa-0000-4000-8000-000000000001'
const TERMINAL = 'term-1'
const TEXT = 'claim 3'
const paste = (text: string): string => `\x1b[200~${text}\x1b[201~`

interface World {
  wiring: SendWiring
  deps: SendWiringDeps
  writes: string[]
  logs: string[]
  card: Partial<Session>
  /** Answer the held screen reads; later reads answer at once. */
  release: () => void
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/** One card with `scripted` absent over the fake claude. From read number `holdFrom` on (1 is
 *  the first), reads wait for `release`. */
function world(opts: { width?: number; holdFrom?: number } = {}): World {
  const fake = createFakeClaude({ now: () => Date.now(), ...(opts.width && { width: opts.width }) })
  const writes: string[] = []
  const logs: string[] = []
  const held: Array<() => void> = []
  const card: Partial<Session> = { status: 'WaitingForInput' }
  const read = (cb: (screen: ScreenRead) => void): void => {
    while (fake.step());
    fake.draw()
    cb(fake.screen())
  }
  let holdFrom = opts.holdFrom ?? Infinity
  let reads = 0
  const deps: SendWiringDeps = {
    hub: () => ({
      terminalIdFor: (id) => (id === SESSION ? TERMINAL : null),
      sessionIdForTerminal: (id) => (id === TERMINAL ? SESSION : null),
      getSession: () => card as Session,
      questionOpenFor: () => false
    }),
    terminals: () => ({
      readScreen: (_id, cb) => {
        reads += 1
        if (reads >= holdFrom) held.push(() => read(cb))
        else read(cb)
      },
      writeSend: (_id, data) => {
        writes.push(data)
        fake.write(data)
        return true
      }
    }),
    operatorInput: { lastWriteAt: () => null, writesSince: () => 0 },
    version: { last: () => '2.1.356 (Claude Code)', read: () => null },
    timers: fastClock(),
    log: (line) => logs.push(line)
  }
  const release = (): void => {
    holdFrom = Infinity
    for (const answer of held.splice(0)) answer()
  }
  return { wiring: createSendWiring(deps), deps, writes, logs, card, release }
}

/** A text that wraps to many rows: more than the fake's 24 at this width. */
const WIDTH = 24
const TOO_TALL = 'abcdefghij '.repeat(45).trim()

describe('sendFromPhone', () => {
  it('sends into a card that is not Scripted', async () => {
    const w = world()
    expect(await w.wiring.sendFromPhone(TERMINAL, TEXT)).toEqual({ ok: true })
    expect(w.writes).toEqual([paste(TEXT), '\r'])
  })

  it('leaves the API/MCP door strict on the same card', async () => {
    const w = world()
    await w.wiring.sendFromPhone(TERMINAL, TEXT)
    w.writes.length = 0
    expect(await w.wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'session_not_scripted'
    })
    expect(w.writes).toEqual([])
  })

  it('a text the screen has no room for is input_no_room, with no write', async () => {
    const w = world({ width: WIDTH })
    expect(await w.wiring.sendFromPhone(TERMINAL, TOO_TALL)).toEqual({
      ok: false,
      code: 'input_no_room'
    })
    expect(w.writes).toEqual([])
    expect(w.logs).toEqual([`[claude-watcher][send] code=input_no_room session=${TERMINAL}`])
  })

  it('a phone send and an API send at once: one paste, one send_in_progress', async () => {
    const w = world({ holdFrom: 1 })
    w.card.scripted = true
    const phone = w.wiring.sendFromPhone(TERMINAL, TEXT)
    const api = w.wiring.sendToSession(SESSION, 'other words')
    w.release()
    const results = await Promise.all([phone, api])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, code: 'send_in_progress' }])
    expect(w.writes.filter((data) => data !== '\r')).toHaveLength(1)
    // The phone's room check is awaited first, so the API call is the one that reaches the core.
    expect(results).toEqual([{ ok: false, code: 'send_in_progress' }, { ok: true }])
  })

  it('an API send while a phone send is in flight is send_in_progress', async () => {
    const w = world({ holdFrom: 2 })
    w.card.scripted = true
    const phone = w.wiring.sendFromPhone(TERMINAL, TEXT)
    await settle() // the room check has read, the core's read is held
    const api = w.wiring.sendToSession(SESSION, 'other words')
    w.release()
    expect(await api).toEqual({ ok: false, code: 'send_in_progress' })
    expect(await phone).toEqual({ ok: true })
    expect(w.writes).toEqual([paste(TEXT), '\r'])
  })

  it('a card that needs permission by the time of the read gets no write', async () => {
    const w = world({ holdFrom: 1 })
    const pending = w.wiring.sendFromPhone(TERMINAL, TEXT)
    w.card.status = 'NeedsPermission'
    w.release()
    expect(await pending).toEqual({ ok: false, code: 'input_not_ready' })
    expect(w.writes).toEqual([])
  })

  it('a card that needs permission during the core’s own read gets no write', async () => {
    const w = world({ holdFrom: 2 })
    const pending = w.wiring.sendFromPhone(TERMINAL, TEXT)
    await settle()
    w.card.status = 'NeedsPermission'
    w.release()
    expect(await pending).toEqual({ ok: false, code: 'input_not_ready' })
    expect(w.writes).toEqual([])
  })

  it('500 emoji are pasted whole and submitted', async () => {
    const w = world()
    const text = '😀'.repeat(500)
    expect(await w.wiring.sendFromPhone(TERMINAL, text)).toEqual({ ok: true })
    expect(w.writes).toEqual([paste(text), '\r'])
  })

  it('a terminal that is gone is session_not_live', async () => {
    const w = world()
    const wiring = createSendWiring({ ...w.deps, terminals: () => null })
    expect(await wiring.sendFromPhone(TERMINAL, TEXT)).toEqual({
      ok: false,
      code: 'session_not_live'
    })
  })

  it('a screen read that throws is answered by the core: session_not_live', async () => {
    const w = world()
    const wiring = createSendWiring({
      ...w.deps,
      terminals: () => ({
        readScreen: () => {
          throw new Error('mirror')
        },
        writeSend: () => true
      })
    })
    expect(await wiring.sendFromPhone(TERMINAL, TEXT)).toEqual({
      ok: false,
      code: 'session_not_live'
    })
    // The whole lines: the room check's error path must not add the text to any of them.
    expect(w.logs).toEqual(
      ['send_internal_error', 'send_internal_error', 'session_not_live'].map(
        (code) => `[claude-watcher][send] code=${code} session=${TERMINAL}`
      )
    )
  })

  it('a forged id no card holds is in no log line', async () => {
    const w = world()
    expect(await w.wiring.sendFromPhone('x\nFORGED code=ok', TEXT)).toEqual({
      ok: false,
      code: 'session_not_live'
    })
    expect(w.logs).toEqual(['[claude-watcher][send] code=session_not_live'])
  })

  it('a forged id reads no screen, so a read that would throw logs nothing of it', async () => {
    const w = world()
    const wiring = createSendWiring({
      ...w.deps,
      terminals: () => ({
        readScreen: () => {
          throw new Error('mirror')
        },
        writeSend: () => true
      })
    })
    await wiring.sendFromPhone('x\nFORGED code=ok', TEXT)
    expect(w.logs).toEqual(['[claude-watcher][send] code=session_not_live'])
  })
})
