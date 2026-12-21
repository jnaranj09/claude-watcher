// Invariant I9 of the phone Chat view (spec 2026-12-16 "Invariants", "Wire", machine M5; D16): the
// socket's `chat.changed { terminalId }` push, coalesced per socket and per terminal. A burst on
// one terminal sends at once and once at the window's end; a lone grow sends one; two terminals
// inside one window each send at once; a session without a terminal sends nothing; nothing after
// the socket closes; `past.changed` keeps its timing (I9 of the 2026-12-10 spec) while chat pushes
// share the coalescer. Fake timers, a fake socket, a fake hub that keeps its grow listeners.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_CHANGED_WINDOW_MS } from '../../shared/remote/chat'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'
import { makeFakeContext } from '../api/testSupport'
import { createRemoteSessions, PAST_CHANGED_WINDOW_MS } from './remoteSession'
import { makeFakeHub, makeFakeSocket, makeFakeTerminals, type FakeSocket } from './test/testRemote'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const S1 = '11111111-0000-4000-8000-000000000001'
const S2 = '22222222-0000-4000-8000-000000000002'
const ORPHAN = '33333333-0000-4000-8000-000000000003'
const TERMINALS: Record<string, string> = { [S1]: 't1', [S2]: 't2' }

function rig(): {
  socket: FakeSocket
  grow: (sessionId: string) => void
  pastChange: () => void
  growListeners: () => number
  chat: () => string[]
  past: () => number
} {
  const growCbs = new Set<(sessionId: string) => void>()
  const pastCbs = new Set<() => void>()
  const attach = createRemoteSessions({
    hub: makeFakeHub({
      terminalIdFor: (s: string) => TERMINALS[s] ?? null,
      onTranscriptGrow: (cb: (sessionId: string) => void) => {
        growCbs.add(cb)
        return () => void growCbs.delete(cb)
      }
    }),
    terminals: makeFakeTerminals(),
    commands: [],
    context: makeFakeContext().ctx,
    appVersion: 'test',
    log: () => undefined,
    pastSessions: {
      onChange: (cb) => {
        pastCbs.add(cb)
        return () => void pastCbs.delete(cb)
      }
    }
  })
  const socket = makeFakeSocket()
  attach(socket, { id: 'dev', name: 'Pixel' })
  socket.deliver(
    JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
  )
  return {
    socket,
    grow: (id) => growCbs.forEach((cb) => cb(id)),
    pastChange: () => pastCbs.forEach((cb) => cb()),
    growListeners: () => growCbs.size,
    chat: () =>
      socket
        .frames()
        .flatMap((f) =>
          f.type === 'chat.changed' ? [(f as { terminalId: string }).terminalId] : []
        ),
    past: () => socket.frames().filter((f) => f.type === 'past.changed').length
  }
}

describe('chat.changed coalescing per terminal (I9)', () => {
  it('uses the same window as past.changed (250 ms)', () => {
    expect(CHAT_CHANGED_WINDOW_MS).toBe(PAST_CHANGED_WINDOW_MS)
    expect(CHAT_CHANGED_WINDOW_MS).toBe(250)
  })

  it('a lone grow sends one chat.changed with the terminal id, and no more', () => {
    const r = rig()
    r.grow(S1)
    expect(r.chat()).toEqual(['t1'])
    vi.advanceTimersByTime(1000)
    expect(r.chat()).toEqual(['t1'])
  })

  it('a burst on one terminal sends at once and once at the end of the window', () => {
    const r = rig()
    r.grow(S1)
    vi.advanceTimersByTime(40)
    r.grow(S1)
    vi.advanceTimersByTime(60)
    r.grow(S1)
    expect(r.chat()).toEqual(['t1'])
    vi.advanceTimersByTime(149)
    expect(r.chat()).toEqual(['t1'])
    vi.advanceTimersByTime(1)
    expect(r.chat()).toEqual(['t1', 't1'])
    vi.advanceTimersByTime(1000)
    expect(r.chat()).toEqual(['t1', 't1'])
  })

  it("two terminals inside one window each send at once; t2's grow does not mark t1", () => {
    const r = rig()
    r.grow(S1)
    vi.advanceTimersByTime(20)
    r.grow(S2)
    expect(r.chat()).toEqual(['t1', 't2'])
    vi.advanceTimersByTime(1000)
    expect(r.chat()).toEqual(['t1', 't2'])
  })

  it('a session with no terminal sends nothing', () => {
    const r = rig()
    r.grow(ORPHAN)
    vi.advanceTimersByTime(1000)
    expect(r.chat()).toEqual([])
  })

  it('closing the socket unsubscribes and cancels a marked window: nothing more is sent', () => {
    const r = rig()
    expect(r.growListeners()).toBe(1)
    r.grow(S1)
    r.grow(S1)
    r.socket.emitClose()
    expect(r.growListeners()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(1000)
    expect(r.chat()).toEqual(['t1'])
  })

  it('past.changed keeps its timing (0 and 250 ms) while chat pushes come in between', () => {
    const r = rig()
    r.pastChange()
    expect(r.past()).toBe(1)
    vi.advanceTimersByTime(50)
    r.grow(S1)
    expect(r.chat()).toEqual(['t1'])
    expect(r.past()).toBe(1)
    vi.advanceTimersByTime(50)
    r.pastChange()
    expect(r.past()).toBe(1)
    vi.advanceTimersByTime(149)
    expect(r.past()).toBe(1)
    vi.advanceTimersByTime(1)
    expect(r.past()).toBe(2)
    vi.advanceTimersByTime(1000)
    expect(r.past()).toBe(2)
    expect(r.chat()).toEqual(['t1'])
  })
})
