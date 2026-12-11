// Invariant I9 of phone tags (spec 2026-12-10 "Invariants", model `PastReload2`): the `past.changed`
// coalescer per socket. The first change of a quiet period sends at once and opens a 250 ms
// window; a change inside it marks it; a marked window sends ONE more frame when it ends; closing
// the socket cancels the window. Fake timers, a fake socket and a fake Past store that keeps its
// listeners. LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeFakeContext } from '../api/testSupport'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'
import { createRemoteSessions } from './remoteSession'
import { makeFakeHub, makeFakeSocket, makeFakeTerminals, type FakeSocket } from './test/testRemote'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function rig(): {
  socket: FakeSocket
  change: () => void
  listeners: () => number
  pastFrames: () => number
} {
  const cbs = new Set<() => void>()
  const attach = createRemoteSessions({
    hub: makeFakeHub(),
    terminals: makeFakeTerminals(),
    commands: [],
    context: makeFakeContext().ctx,
    appVersion: 'test',
    log: () => undefined,
    pastSessions: {
      onChange: (cb) => {
        cbs.add(cb)
        return () => void cbs.delete(cb)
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
    change: () => cbs.forEach((cb) => cb()),
    listeners: () => cbs.size,
    pastFrames: () => socket.frames().filter((f) => f.type === 'past.changed').length
  }
}

describe('past.changed coalescing (I9)', () => {
  it('subscribes once after a good hello and sends nothing before a change', () => {
    const r = rig()
    expect(r.listeners()).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(r.pastFrames()).toBe(0)
  })

  it('changes at 0 and 100 ms send frames at 0 and 250 ms, and no more', () => {
    const r = rig()
    r.change()
    expect(r.pastFrames()).toBe(1)
    vi.advanceTimersByTime(100)
    r.change()
    expect(r.pastFrames()).toBe(1)
    vi.advanceTimersByTime(149)
    expect(r.pastFrames()).toBe(1)
    vi.advanceTimersByTime(1)
    expect(r.pastFrames()).toBe(2)
    vi.advanceTimersByTime(750)
    expect(r.pastFrames()).toBe(2)
  })

  it('one change at 0 sends exactly one frame', () => {
    const r = rig()
    r.change()
    vi.advanceTimersByTime(1000)
    expect(r.pastFrames()).toBe(1)
  })

  it('a change at 300 ms, after a quiet window closed, sends at once', () => {
    const r = rig()
    r.change()
    vi.advanceTimersByTime(300)
    expect(r.pastFrames()).toBe(1)
    r.change()
    expect(r.pastFrames()).toBe(2)
    vi.advanceTimersByTime(1000)
    expect(r.pastFrames()).toBe(2)
  })

  it('close at 100 ms after a change at 0 sends no second frame and unsubscribes', () => {
    const r = rig()
    r.change()
    vi.advanceTimersByTime(50)
    r.change() // marks the window
    vi.advanceTimersByTime(50)
    r.socket.emitClose()
    expect(r.listeners()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(1000)
    expect(r.pastFrames()).toBe(1)
  })
})
