// Spec 2026-11-25 §3 — the two kinds of reader of a pty. A WINDOW sink keeps the renderer-ACK flow
// control and is the only kind that may pause the pty. A REMOTE sink never pauses it: past a high
// mark of buffered bytes it stops posting, and once the socket drains below the low mark it needs
// a fresh snapshot (T-P7).
import { describe, it, expect, vi } from 'vitest'
import { createTerminalManager } from './terminalManager'
import {
  createRemoteSink,
  createWindowSink,
  REMOTE_HIGH_MARK,
  REMOTE_LOW_MARK
} from './terminalSinks'
import type { IPtyLike } from './ptyFactory'
import type { TerminalPortMainMessage } from '../../shared/ipc/contract'

function fakePty(): { pty: IPtyLike; emit: (d: string) => void; pauses: () => number } {
  let dataCb: ((d: string) => void) | null = null
  let pauses = 0
  return {
    pty: {
      pid: 1,
      onData: (cb) => {
        dataCb = cb
        return { dispose: () => undefined }
      },
      onExit: () => ({ dispose: () => undefined }),
      write: () => undefined,
      resize: () => undefined,
      pause: () => {
        pauses++
      },
      resume: () => undefined,
      kill: () => undefined
    },
    emit: (d) => dataCb?.(d),
    pauses: () => pauses
  }
}

function remote(): {
  sink: ReturnType<typeof createRemoteSink>
  sent: TerminalPortMainMessage[]
  buffered: { value: number }
} {
  const sent: TerminalPortMainMessage[] = []
  const buffered = { value: 0 }
  const sink = createRemoteSink(
    'phone-1',
    (m) => sent.push(m),
    () => buffered.value
  )
  return { sink, sent, buffered }
}

describe('window sink', () => {
  it('counts an output chunk and a snapshot as sent; an exit is not counted', () => {
    const pause = vi.fn()
    const resume = vi.fn()
    const posts: TerminalPortMainMessage[] = []
    const sink = createWindowSink(
      'tok',
      {
        postMessage: (m) => posts.push(m),
        onMessage: () => undefined,
        start: () => undefined,
        close: () => undefined
      },
      { highWater: 2, lowWater: 0, pause, resume }
    )
    expect(sink.kind).toBe('window')
    sink.post({ type: 'snapshot', data: 's' })
    expect(sink.flow.backlog).toBe(1)
    sink.post({ type: 'exit', exitCode: 0 })
    expect(sink.flow.backlog).toBe(1)
    sink.post({ type: 'output', data: 'x' })
    expect(pause).toHaveBeenCalledTimes(1)
    expect(posts.map((p) => p.type)).toEqual(['snapshot', 'exit', 'output'])
  })
})

describe('remote sink', () => {
  it('posts every message while the socket is below the high mark', () => {
    const { sink, sent } = remote()
    sink.post({ type: 'output', data: 'a' })
    sink.post({ type: 'output', data: 'b' })
    expect(sent).toEqual([
      { type: 'output', data: 'a' },
      { type: 'output', data: 'b' }
    ])
    expect(sink.kind).toBe('remote')
  })

  it('stops posting once bufferedAmount passes the high mark, and is due a resync only below the low mark', () => {
    const { sink, sent, buffered } = remote()
    sink.post({ type: 'output', data: 'a' })
    buffered.value = REMOTE_HIGH_MARK + 1
    sink.post({ type: 'output', data: 'b' }) // sent, and the socket is now over the mark
    sink.post({ type: 'output', data: 'c' }) // dropped
    expect(sent).toEqual([
      { type: 'output', data: 'a' },
      { type: 'output', data: 'b' }
    ])
    expect(sink.resyncDue()).toBe(false)
    buffered.value = REMOTE_LOW_MARK + 1 // below high, not yet below low
    expect(sink.resyncDue()).toBe(false)
    buffered.value = REMOTE_LOW_MARK - 1
    expect(sink.resyncDue()).toBe(true)
  })

  it('a snapshot is always sent and ends the stall; an exit is sent while stalled', () => {
    const { sink, sent, buffered } = remote()
    buffered.value = REMOTE_HIGH_MARK + 1
    sink.post({ type: 'output', data: 'b' })
    sink.post({ type: 'output', data: 'dropped' })
    buffered.value = 0
    sink.post({ type: 'snapshot', data: 'screen' })
    expect(sink.resyncDue()).toBe(false)
    sink.post({ type: 'output', data: 'live again' })
    expect(
      sent.map((m) => (m.type === 'output' || m.type === 'snapshot' ? m.data : m.type))
    ).toEqual(['b', 'screen', 'live again'])
    buffered.value = REMOTE_HIGH_MARK + 1
    sink.post({ type: 'output', data: 'x' })
    sink.post({ type: 'exit', exitCode: 1 })
    expect(sent.at(-1)).toEqual({ type: 'exit', exitCode: 1 })
  })

  it('close runs the close hook once', () => {
    const closed = vi.fn()
    const sink = createRemoteSink(
      'p',
      () => undefined,
      () => 0,
      closed
    )
    sink.close()
    sink.close()
    expect(closed).toHaveBeenCalledTimes(1)
  })
})

describe('a remote sink on a live terminal', () => {
  it('a remote sink never pauses the pty', () => {
    const f = fakePty()
    const mgr = createTerminalManager({
      ptyFactory: () => f.pty,
      spawnDefaults: { file: '/bin/bash' },
      onExit: vi.fn(),
      flowControl: { highWater: 3, lowWater: 1 }
    })
    mgr.spawn('t1', {}, 120, 40)
    const sent: TerminalPortMainMessage[] = []
    // The socket never drains: bufferedAmount stays far over the high mark.
    const sink = createRemoteSink(
      'phone',
      (m) => sent.push(m),
      () => REMOTE_HIGH_MARK * 10
    )
    expect(mgr.attachSink('t1', sink)).toBe(true)
    for (let i = 0; i < 500; i++) f.emit(`chunk ${i}\r\n`)
    expect(f.pauses()).toBe(0)
    // It stopped posting after the first chunk that found the socket over the mark.
    expect(sent.length).toBeLessThanOrEqual(1)
  })
})
