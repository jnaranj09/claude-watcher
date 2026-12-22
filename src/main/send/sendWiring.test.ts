// Main's adapter in front of the one guarded send core (ruling R25): session id → terminal via the
// hub, the card read through the terminal's CURRENT session (so a send keeps its terminal across a
// `/clear`), `scripted` mapped `=== true`, the installed claude's version from the launch gate's
// read, screen reads and writes through the terminal manager, and `dispose` on quit.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '../../shared/schemas/session'
import { createSendWiring, realSendTimers, type SendWiringDeps } from './sendWiring'
import { fastClock } from './test/coreRig'
import { createFakeClaude } from './test/fakeClaude'

const SESSION = 'aaaaaaaa-0000-4000-8000-000000000001'
const CLEARED = 'aaaaaaaa-0000-4000-8000-000000000009'
const TERMINAL = 'term-1'
const TEXT = 'claim 3'

interface World {
  deps: SendWiringDeps
  writes: string[]
  logs: string[]
  /** The terminal's current session id (a `/clear` changes it). */
  bound: { sessionId: string }
  cards: Map<string, Partial<Session>>
  questionOpen: Set<string>
  version: { last: string | null | undefined; reads: number }
}

function world(): World {
  const fake = createFakeClaude({ now: () => Date.now() })
  const w: World = {
    writes: [],
    logs: [],
    bound: { sessionId: SESSION },
    cards: new Map([[SESSION, { scripted: true, status: 'WaitingForInput' }]]),
    questionOpen: new Set(),
    version: { last: '2.1.353 (Claude Code)', reads: 0 },
    deps: {
      hub: () => ({
        terminalIdFor: (id) => (id === w.bound.sessionId ? TERMINAL : null),
        sessionIdForTerminal: (id) => (id === TERMINAL ? w.bound.sessionId : null),
        getSession: (id) => w.cards.get(id) as Session | undefined,
        questionOpenFor: (id) => w.questionOpen.has(id)
      }),
      terminals: () => ({
        readScreen: (_id, cb) => {
          while (fake.step());
          fake.draw()
          cb(fake.screen())
        },
        writeSend: (_id, data) => {
          w.writes.push(data)
          fake.write(data)
          return true
        }
      }),
      operatorInput: { lastWriteAt: () => null, writesSince: () => 0 },
      version: {
        last: () => w.version.last,
        read: () => {
          w.version.reads += 1
          return '2.1.353 (Claude Code)'
        }
      },
      timers: fastClock(),
      log: (line) => w.logs.push(line)
    }
  }
  return w
}

describe('createSendWiring', () => {
  it('sends to the terminal the session runs in: paste, then Enter on the exact text', async () => {
    const w = world()
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({ ok: true })
    expect(w.writes).toEqual([`\x1b[200~${TEXT}\x1b[201~`, '\r'])
    wiring.dispose()
  })

  it('a session id bound to no terminal is session_not_found, with no write', async () => {
    const w = world()
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(CLEARED, TEXT)).toEqual({
      ok: false,
      code: 'session_not_found'
    })
    expect(w.writes).toEqual([])
  })

  it('with no hub yet every send is session_not_found', async () => {
    const w = world()
    const wiring = createSendWiring({ ...w.deps, hub: () => null })
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'session_not_found'
    })
  })

  it('a card with scripted absent is session_not_scripted (R1: absent is off)', async () => {
    const w = world()
    w.cards.set(SESSION, { status: 'WaitingForInput' })
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'session_not_scripted'
    })
    expect(w.writes).toEqual([])
  })

  it('an open AskUserQuestion on the card is input_not_ready', async () => {
    const w = world()
    w.questionOpen.add(SESSION)
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'input_not_ready'
    })
  })

  it('the card is read through the terminal’s current session after a /clear', async () => {
    const w = world()
    // The terminal now runs under the cleared id; the old card is gone from the board.
    w.bound.sessionId = CLEARED
    w.cards = new Map([[CLEARED, { scripted: true, status: 'YourTurn' }]])
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(CLEARED, TEXT)).toEqual({ ok: true })
  })

  it('a bound terminal whose card left the board is session_not_live', async () => {
    const w = world()
    w.cards.clear()
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'session_not_live'
    })
  })

  it.each([
    ['an untested version', '2.2.0 (Claude Code)'],
    ['an unreadable version', null]
  ])('%s of the installed claude is claude_untested, with no new probe', async (_, last) => {
    const w = world()
    w.version.last = last
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'claude_untested'
    })
    expect(w.version.reads).toBe(0)
  })

  it('reads the version once when the launch gate never did', async () => {
    const w = world()
    w.version.last = undefined
    const wiring = createSendWiring(w.deps)
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({ ok: true })
    expect(w.version.reads).toBe(1)
  })

  it('with no terminal manager the read is null: session_not_live, nothing written', async () => {
    const w = world()
    const wiring = createSendWiring({ ...w.deps, terminals: () => null })
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'session_not_live'
    })
  })

  it('dispose settles a send in flight as session_not_live and stops every write', async () => {
    const w = world()
    const held: Array<() => void> = []
    const wiring = createSendWiring({
      ...w.deps,
      // The read never answers until released: the send waits in phase 1.
      terminals: () => ({
        readScreen: (_id, cb) => held.push(() => cb(null)),
        writeSend: vi.fn(() => true)
      })
    })
    const pending = wiring.sendToSession(SESSION, TEXT)
    wiring.dispose()
    expect(await pending).toEqual({ ok: false, code: 'session_not_live' })
    expect(await wiring.sendToSession(SESSION, TEXT)).toEqual({
      ok: false,
      code: 'session_not_live'
    })
  })

  it('logs the code and the terminal id only, never the text', async () => {
    const w = world()
    w.cards.set(SESSION, { status: 'WaitingForInput' })
    const wiring = createSendWiring(w.deps)
    await wiring.sendToSession(SESSION, 'MARK-9 secret')
    expect(w.logs).toEqual([`[claude-watcher][send] code=session_not_scripted session=${TERMINAL}`])
  })
})

describe('realSendTimers', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('fires a timer once, and a cleared one never', () => {
    const timers = realSendTimers()
    const fired: string[] = []
    timers.setTimeout(() => fired.push('kept'), 50)
    const dropped = timers.setTimeout(() => fired.push('cleared'), 50)
    timers.clearTimeout(dropped)
    timers.clearTimeout('not a handle of ours')
    vi.advanceTimersByTime(100)
    expect(fired).toEqual(['kept'])
    expect(timers.now()).toBe(Date.now())
  })
})
