// Spec 2026-11-25 §2 — main owns the pty: `spawn` needs no reader, `attach` and `detach` add and
// remove readers, and only `stop` (or the pty's own exit) ends it. A viewer coming or going never
// spawns and never kills (Risks row 2: StrictMode double mount, a reload).
import { describe, it, expect, vi } from 'vitest'
import { createTerminalManager, type PortLike } from './terminalManager'
import type { IPtyLike, PtyFactory } from './ptyFactory'
import type {
  TerminalPortMainMessage,
  TerminalPortRendererMessage
} from '../../shared/ipc/contract'

function makeFakePty(): {
  pty: IPtyLike
  emitData: (data: string) => void
  emitExit: (exitCode: number) => void
  writes: string[]
  pauses: () => number
  resumes: () => number
  killed: () => boolean
} {
  let dataCb: ((data: string) => void) | null = null
  let exitCb: ((e: { exitCode: number }) => void) | null = null
  const writes: string[] = []
  let pauses = 0
  let resumes = 0
  let killed = false
  const pty: IPtyLike = {
    pid: 4242,
    onData: (cb) => {
      dataCb = cb
      return { dispose: () => (dataCb = null) }
    },
    onExit: (cb) => {
      exitCb = cb
      return { dispose: () => (exitCb = null) }
    },
    write: (data) => writes.push(data),
    resize: () => undefined,
    pause: () => {
      pauses++
    },
    resume: () => {
      resumes++
    },
    kill: () => {
      killed = true
    }
  }
  return {
    pty,
    emitData: (data) => dataCb?.(data),
    emitExit: (exitCode) => exitCb?.({ exitCode }),
    writes,
    pauses: () => pauses,
    resumes: () => resumes,
    killed: () => killed
  }
}

function makeFakePort(): {
  port: PortLike
  fromRenderer: (m: TerminalPortRendererMessage) => void
  closeFromRenderer: () => void
  posts: TerminalPortMainMessage[]
  closed: () => boolean
} {
  let msgCb: ((m: TerminalPortRendererMessage) => void) | null = null
  let closeCb: (() => void) | null = null
  const posts: TerminalPortMainMessage[] = []
  let closed = false
  return {
    port: {
      postMessage: (m) => posts.push(m),
      onMessage: (cb) => {
        msgCb = cb
      },
      onClose: (cb) => {
        closeCb = cb
      },
      start: () => undefined,
      close: () => {
        closed = true
      }
    },
    fromRenderer: (m) => msgCb?.(m),
    closeFromRenderer: () => closeCb?.(),
    posts,
    closed: () => closed
  }
}

const SPAWN_DEFAULTS = { file: '/bin/bash' }

function setup(flowControl?: { highWater: number; lowWater: number }): {
  mgr: ReturnType<typeof createTerminalManager>
  pty: ReturnType<typeof makeFakePty>
  spawned: () => number
  onExit: ReturnType<typeof vi.fn>
} {
  const pty = makeFakePty()
  let spawned = 0
  const ptyFactory: PtyFactory = () => {
    spawned++
    return pty.pty
  }
  const onExit = vi.fn()
  const mgr = createTerminalManager({
    ptyFactory,
    spawnDefaults: SPAWN_DEFAULTS,
    onExit,
    ...(flowControl !== undefined ? { flowControl } : {})
  })
  return { mgr, pty, spawned: () => spawned, onExit }
}

describe('terminalManager — spawn, attach, detach (spec 2026-11-25 §2)', () => {
  it('spawn makes a live terminal with NO sink; output with nobody reading is dropped, not an error', () => {
    const { mgr, pty, spawned } = setup()
    expect(mgr.spawn('t1', {}, 120, 40)).toBe(true)
    expect(spawned()).toBe(1)
    expect(mgr.has('t1')).toBe(true)
    expect(mgr.sinkCount('t1')).toBe(0)
    expect(() => pty.emitData('nobody is reading')).not.toThrow()
  })

  it('output printed before the FIRST reader attaches reaches it as a screen snapshot (claude startup screen)', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emitData('startup 1\r\n')
    pty.emitData('startup 2')
    const a = makeFakePort()
    mgr.attach('t1', { id: 'tokA', port: a.port })
    await vi.waitFor(() => expect(a.posts).toHaveLength(1))
    const first = a.posts[0]
    expect(first?.type).toBe('snapshot')
    expect(first?.type === 'snapshot' ? first.data : '').toContain('startup 1')
    expect(first?.type === 'snapshot' ? first.data : '').toContain('startup 2')
    // A later reader gets the same screen, not raw bytes.
    mgr.detach('t1', 'tokA')
    const b = makeFakePort()
    mgr.attach('t1', { id: 'tokB', port: b.port })
    await vi.waitFor(() => expect(b.posts).toHaveLength(1))
    expect(b.posts[0]?.type).toBe('snapshot')
  })

  it('output far past the mirror scrollback still attaches as ONE bounded snapshot, never mid-sequence', async () => {
    const pty = makeFakePty()
    const mgr = createTerminalManager({
      ptyFactory: () => pty.pty,
      spawnDefaults: SPAWN_DEFAULTS,
      onExit: vi.fn()
    })
    mgr.spawn('t1', {}, 120, 40)
    const chunk = `${'x'.repeat(100)}\r\n`
    for (let i = 0; i < 5000; i++) pty.emitData(`${i} ${chunk}`)
    const a = makeFakePort()
    mgr.attach('t1', { id: 'tokA', port: a.port })
    await vi.waitFor(() => expect(a.posts).toHaveLength(1))
    const snap = a.posts[0]
    expect(snap?.type).toBe('snapshot')
    const data = snap?.type === 'snapshot' ? snap.data : ''
    expect(data).toContain('4999 ')
    expect(data).not.toContain('\r\n0 x') // the oldest lines are gone: the scrollback is capped
    expect(data.length).toBeLessThan(200 * 1024)
  })

  it('spawn passes the size and the spec to the pty factory', () => {
    const seen: Array<{ cols?: number; rows?: number; file: string; cwd?: string }> = []
    const mgr = createTerminalManager({
      ptyFactory: (opts) => {
        seen.push({
          ...(opts.cols !== undefined ? { cols: opts.cols } : {}),
          ...(opts.rows !== undefined ? { rows: opts.rows } : {}),
          file: opts.file,
          ...(opts.cwd !== undefined ? { cwd: opts.cwd } : {})
        })
        return makeFakePty().pty
      },
      spawnDefaults: SPAWN_DEFAULTS,
      onExit: vi.fn()
    })
    mgr.spawn('t1', { file: '/usr/bin/claude', cwd: '/home/op/proj/' }, 120, 40)
    expect(seen).toEqual([{ cols: 120, rows: 40, file: '/usr/bin/claude', cwd: '/home/op/proj' }])
  })

  it('attach adds a reader: output reaches it and its input reaches the pty', () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    const a = makeFakePort()
    expect(mgr.attach('t1', { id: 'tokA', port: a.port })).toBe(true)
    pty.emitData('hi')
    expect(a.posts).toEqual([{ type: 'output', data: 'hi' }])
    a.fromRenderer({ type: 'input', data: 'ls\n' })
    expect(pty.writes).toEqual(['ls\n'])
  })

  it('detach never kills: the pty lives on with no reader, and a later attach reads it again', async () => {
    const { mgr, pty, onExit } = setup()
    mgr.spawn('t1', {}, 120, 40)
    const a = makeFakePort()
    mgr.attach('t1', { id: 'tokA', port: a.port })
    mgr.detach('t1', 'tokA')
    expect(a.closed()).toBe(true)
    expect(pty.killed()).toBe(false)
    expect(mgr.has('t1')).toBe(true)
    expect(mgr.sinkCount('t1')).toBe(0)
    expect(onExit).not.toHaveBeenCalled()
    // The detached port gets nothing more.
    pty.emitData('later')
    expect(a.posts).toEqual([])
    // A later reader gets the screen (which holds 'later'), then live chunks.
    const b = makeFakePort()
    mgr.attach('t1', { id: 'tokB', port: b.port })
    await vi.waitFor(() => expect(b.posts).toHaveLength(1))
    expect(b.posts[0]?.type).toBe('snapshot')
    pty.emitData('again')
    expect(b.posts.slice(1)).toEqual([{ type: 'output', data: 'again' }])
  })

  it('a second attach spawns nothing and takes nothing away from the first', () => {
    const { mgr, pty, spawned } = setup()
    mgr.spawn('t1', {}, 120, 40)
    const a = makeFakePort()
    const b = makeFakePort()
    mgr.attach('t1', { id: 'tokA', port: a.port })
    mgr.attach('t1', { id: 'tokB', port: b.port })
    expect(spawned()).toBe(1)
    expect(mgr.sinkCount('t1')).toBe(2)
    expect(a.closed()).toBe(false)
    pty.emitData('x')
    expect(a.posts).toHaveLength(1)
    expect(b.posts).toHaveLength(1)
  })

  it('spawn on a live terminal spawns nothing (a second open, a StrictMode remount)', () => {
    const { mgr, spawned } = setup()
    mgr.spawn('t1', {}, 120, 40)
    expect(mgr.spawn('t1', {}, 80, 24)).toBe(true)
    expect(spawned()).toBe(1)
  })

  it('attach to an unknown terminal closes the port and says no', () => {
    const { mgr } = setup()
    const a = makeFakePort()
    expect(mgr.attach('ghost', { id: 'tokA', port: a.port })).toBe(false)
    expect(a.closed()).toBe(true)
  })

  it('stop kills: every port closes, then the pty dies, and no exit push fires', () => {
    const { mgr, pty, onExit } = setup()
    mgr.spawn('t1', {}, 120, 40)
    const a = makeFakePort()
    const b = makeFakePort()
    mgr.attach('t1', { id: 'tokA', port: a.port })
    mgr.attach('t1', { id: 'tokB', port: b.port })
    mgr.stop('t1')
    expect(a.closed()).toBe(true)
    expect(b.closed()).toBe(true)
    expect(pty.killed()).toBe(true)
    expect(mgr.has('t1')).toBe(false)
    expect(onExit).not.toHaveBeenCalled()
  })

  it('a stale-token stop is still a no-op after a second attach (the token follows the newest sink)', () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    mgr.attach('t1', { id: 'tokA', port: makeFakePort().port })
    mgr.attach('t1', { id: 'tokB', port: makeFakePort().port })
    mgr.stop('t1', 'tokA')
    expect(pty.killed()).toBe(false)
    mgr.stop('t1', 'tokB')
    expect(pty.killed()).toBe(true)
  })

  it('a pty exit tells every sink in-band, tears down once and fires onExit once', () => {
    const { mgr, pty, onExit } = setup()
    mgr.spawn('t1', {}, 120, 40)
    const a = makeFakePort()
    const b = makeFakePort()
    mgr.attach('t1', { id: 'tokA', port: a.port })
    mgr.attach('t1', { id: 'tokB', port: b.port })
    pty.emitExit(0)
    expect(a.posts).toContainEqual({ type: 'exit', exitCode: 0 })
    expect(b.posts).toContainEqual({ type: 'exit', exitCode: 0 })
    expect(a.closed() && b.closed()).toBe(true)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(mgr.has('t1')).toBe(false)
  })

  it('a sink whose renderer end closed is dropped (a reloaded page never holds the pty)', () => {
    const { mgr } = setup()
    mgr.spawn('t1', {}, 120, 40)
    const a = makeFakePort()
    mgr.attach('t1', { id: 'tokA', port: a.port })
    a.closeFromRenderer()
    expect(mgr.sinkCount('t1')).toBe(0)
    expect(mgr.has('t1')).toBe(true)
  })

  it('a spawn failure fires onExit(id, 1) and leaves nothing live', () => {
    const onExit = vi.fn()
    const mgr = createTerminalManager({
      ptyFactory: () => {
        throw new Error('boom')
      },
      spawnDefaults: SPAWN_DEFAULTS,
      onExit,
      log: () => undefined
    })
    expect(mgr.spawn('t1', {}, 120, 40)).toBe(false)
    expect(onExit).toHaveBeenCalledWith('t1', 1)
    expect(mgr.has('t1')).toBe(false)
  })
})

describe('terminalManager — the pty pauses while ANY sink is over its mark', () => {
  it('a slow sink holds the pause even while a fast one acks; detaching the slow one resumes', () => {
    const { mgr, pty } = setup({ highWater: 3, lowWater: 1 })
    mgr.spawn('t1', {}, 120, 40)
    const slow = makeFakePort()
    const fast = makeFakePort()
    mgr.attach('t1', { id: 'slow', port: slow.port })
    mgr.attach('t1', { id: 'fast', port: fast.port })
    for (let i = 0; i < 3; i++) {
      pty.emitData('x')
      fast.fromRenderer({ type: 'ack' })
    }
    expect(pty.pauses()).toBe(1) // the slow sink hit the mark
    expect(pty.resumes()).toBe(0) // the fast one's drain does not resume it
    mgr.detach('t1', 'slow')
    expect(pty.resumes()).toBe(1)
  })

  it('the pause comes once however many sinks cross, and the resume only when all drain', () => {
    const { mgr, pty } = setup({ highWater: 2, lowWater: 0 })
    mgr.spawn('t1', {}, 120, 40)
    const a = makeFakePort()
    const b = makeFakePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    mgr.attach('t1', { id: 'b', port: b.port })
    pty.emitData('1')
    pty.emitData('2')
    expect(pty.pauses()).toBe(1)
    a.fromRenderer({ type: 'ack' })
    a.fromRenderer({ type: 'ack' })
    expect(pty.resumes()).toBe(0) // b still holds it
    b.fromRenderer({ type: 'ack' })
    b.fromRenderer({ type: 'ack' })
    expect(pty.resumes()).toBe(1)
  })
})
