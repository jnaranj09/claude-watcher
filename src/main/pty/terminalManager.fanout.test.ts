// Spec 2026-11-25 §3 — fan-out and snapshot. Every pty chunk goes to the screen mirror first, then
// to the live sinks. A sink attached to a terminal that already has output is registered BUFFERING,
// the mirror is flushed, and it gets the snapshot, then every later chunk exactly once.
import { describe, it, expect, vi } from 'vitest'
import { Terminal } from '@xterm/headless'
import { createTerminalManager, type PortLike } from './terminalManager'
import { createRemoteSink, REMOTE_HIGH_MARK, REMOTE_LOW_MARK } from './terminalSinks'
import type { IPtyLike } from './ptyFactory'
import type { TerminalPortMainMessage } from '../../shared/ipc/contract'

function makePty(): {
  pty: IPtyLike
  emit: (d: string) => void
  resizes: Array<[number, number]>
} {
  let dataCb: ((d: string) => void) | null = null
  const resizes: Array<[number, number]> = []
  return {
    pty: {
      pid: 7,
      onData: (cb) => {
        dataCb = cb
        return { dispose: () => undefined }
      },
      onExit: () => ({ dispose: () => undefined }),
      write: () => undefined,
      resize: (c, r) => {
        resizes.push([c, r])
      },
      pause: () => undefined,
      resume: () => undefined,
      kill: () => undefined
    },
    emit: (d) => dataCb?.(d),
    resizes
  }
}

function makePort(): { port: PortLike; posts: TerminalPortMainMessage[]; closed: () => boolean } {
  const posts: TerminalPortMainMessage[] = []
  let closed = false
  return {
    port: {
      postMessage: (m) => posts.push(m),
      onMessage: () => undefined,
      start: () => undefined,
      close: () => {
        closed = true
      }
    },
    posts,
    closed: () => closed
  }
}

function setup(logs: string[] = []): {
  mgr: ReturnType<typeof createTerminalManager>
  pty: ReturnType<typeof makePty>
} {
  const pty = makePty()
  const mgr = createTerminalManager({
    ptyFactory: () => pty.pty,
    spawnDefaults: { file: '/bin/bash' },
    onExit: vi.fn(),
    log: (m) => logs.push(m),
    flowControl: { highWater: 3, lowWater: 1 }
  })
  return { mgr, pty }
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 15))

/** The screen a snapshot paints, as plain rows. */
async function screenOf(snapshot: string, cols = 120, rows = 40): Promise<string[]> {
  const t = new Terminal({ cols, rows, scrollback: 1000, allowProposedApi: true })
  await new Promise<void>((done) => t.write(snapshot, done))
  const buf = t.buffer.active
  const out: string[] = []
  for (let y = 0; y < rows; y++) out.push(buf.getLine(buf.baseY + y)?.translateToString(true) ?? '')
  t.dispose()
  return out
}

const text = (m: TerminalPortMainMessage | undefined): string =>
  m !== undefined && (m.type === 'output' || m.type === 'snapshot') ? m.data : ''

describe('terminalManager — snapshot on attach', () => {
  it('a terminal with output gives its first reader the screen, then later chunks', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('claude is thinking\r\n')
    pty.emit('> ')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    expect(a.posts).toEqual([]) // buffering: nothing posts before the mirror is flushed
    await settle()
    expect(a.posts[0]?.type).toBe('snapshot')
    expect((await screenOf(text(a.posts[0]))).slice(0, 2)).toEqual(['claude is thinking', '> '])
    pty.emit('hello')
    expect(a.posts.slice(1)).toEqual([{ type: 'output', data: 'hello' }])
  })

  it('a chunk that arrives while the sink is buffering comes after the snapshot, once, and not inside it', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('before attach\r\n')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    pty.emit('during flush 1\r\n') // after the flush was asked for, before it ran
    pty.emit('during flush 2\r\n')
    await settle()
    expect(a.posts.map((m) => m.type)).toEqual(['snapshot', 'output', 'output'])
    const rows = await screenOf(text(a.posts[0]))
    expect(rows.join('\n')).toContain('before attach')
    expect(rows.join('\n')).not.toContain('during flush')
    expect(a.posts.slice(1).map(text)).toEqual(['during flush 1\r\n', 'during flush 2\r\n'])
  })

  it('a chunk that arrived before the attach is in the snapshot and is not sent again', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('only once\r\n')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    await settle()
    expect(a.posts).toHaveLength(1)
    expect(text(a.posts[0])).toContain('only once')
  })

  it('a terminal that has printed nothing has no screen to snapshot: the sink is live at once', () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    pty.emit('first')
    expect(a.posts).toEqual([{ type: 'output', data: 'first' }])
  })

  it('a chunk emitted between two attaches: A gets it live, B gets it inside its snapshot', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('start\r\n')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    await settle()
    pty.emit('XMARK\r\n')
    const b = makePort()
    mgr.attach('t1', { id: 'b', port: b.port })
    await settle()
    expect(a.posts.map((m) => m.type)).toEqual(['snapshot', 'output'])
    expect(text(a.posts[0])).not.toContain('XMARK')
    expect(text(a.posts[1])).toBe('XMARK\r\n')
    expect(b.posts.map((m) => m.type)).toEqual(['snapshot'])
    expect(text(b.posts[0])).toContain('XMARK')
  })

  it('a second reader gets the snapshot; the first reader gets no new snapshot', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('one\r\n')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    await settle()
    pty.emit('two\r\n')
    const b = makePort()
    mgr.attach('t1', { id: 'b', port: b.port })
    await settle()
    expect(a.posts.map((m) => m.type)).toEqual(['snapshot', 'output'])
    expect(b.posts.map((m) => m.type)).toEqual(['snapshot'])
    const rows = (await screenOf(text(b.posts[0]))).join('\n')
    expect(rows).toContain('one')
    expect(rows).toContain('two')
  })

  it('the snapshot counts as one sent chunk toward the window flow control', async () => {
    const { mgr, pty } = setup() // pause at 3 unacked
    const pauses = vi.fn()
    pty.pty.pause = pauses
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('x\r\n')
    mgr.attach('t1', { id: 'a', port: makePort().port })
    await settle() // snapshot = 1 unacked
    pty.emit('1')
    expect(pauses).not.toHaveBeenCalled()
    pty.emit('2') // 3 unacked: the mark
    expect(pauses).toHaveBeenCalledTimes(1)
  })

  it('a sink detached while buffering gets nothing, and the terminal lives on', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('x\r\n')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    mgr.detach('t1', 'a')
    await settle()
    expect(a.posts).toEqual([])
    expect(mgr.has('t1')).toBe(true)
  })

  it('a stop while a sink is buffering posts nothing after the close and does not throw', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('x\r\n')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    mgr.stop('t1')
    await settle()
    expect(a.closed()).toBe(true)
    expect(a.posts).toEqual([])
  })

  it('a resize reaches the mirror: output printed after it is parsed at the new size', async () => {
    const { mgr, pty } = setup()
    mgr.spawn('t1', {}, 100, 10)
    pty.emit('first\r\n')
    mgr.resize('t1', 50, 10)
    // The pty now draws 50 columns wide: asking for column 80 lands on column 50.
    pty.emit('\x1b[H\x1b[2J\x1b[1;80Hz')
    const a = makePort()
    mgr.attach('t1', { id: 'a', port: a.port })
    await settle()
    expect(pty.resizes).toEqual([[50, 10]])
    // A 50-column mirror clamps the cursor to column 50 (49 cells to the right of column 1); a
    // mirror left at 100 columns would hold the z at column 80.
    expect(text(a.posts[0])).toContain('\x1b[49Cz')
    const rows = await screenOf(text(a.posts[0]), 50, 10)
    expect(rows[0]?.endsWith('z')).toBe(true)
  })
})

describe('terminalManager — remote sinks (spec §3)', () => {
  function remoteSetup(): {
    mgr: ReturnType<typeof createTerminalManager>
    pty: ReturnType<typeof makePty>
    sent: TerminalPortMainMessage[]
    buffered: { value: number }
    logs: string[]
  } {
    const logs: string[] = []
    const { mgr, pty } = setup(logs)
    const sent: TerminalPortMainMessage[] = []
    const buffered = { value: 0 }
    mgr.spawn('t1', {}, 120, 40)
    pty.emit('screen\r\n')
    mgr.attachSink(
      't1',
      createRemoteSink(
        'phone',
        (m) => sent.push(m),
        () => buffered.value
      )
    )
    return { mgr, pty, sent, buffered, logs }
  }

  it('a remote sink gets a snapshot first and then live chunks', async () => {
    const { pty, sent } = remoteSetup()
    await settle()
    pty.emit('live')
    expect(sent.map((m) => m.type)).toEqual(['snapshot', 'output'])
  })

  it('after the socket drains below the low mark, pollSinks sends a fresh snapshot (code=remote_sink_resync)', async () => {
    const { mgr, pty, sent, buffered, logs } = remoteSetup()
    await settle()
    buffered.value = REMOTE_HIGH_MARK + 1
    pty.emit('a\r\n') // posted: the socket is now over the mark
    pty.emit('b\r\n') // dropped, but part of the screen
    expect(sent.map((m) => m.type)).toEqual(['snapshot', 'output'])
    buffered.value = REMOTE_LOW_MARK - 1
    mgr.pollSinks('t1')
    pty.emit('c\r\n') // arrives while the new snapshot is being made
    await settle()
    expect(logs).toContain('[claude-watcher][term] code=remote_sink_resync')
    expect(sent.map((m) => m.type)).toEqual(['snapshot', 'output', 'snapshot', 'output'])
    const rows = (await screenOf(text(sent[2]))).join('\n')
    expect(rows).toContain('a')
    expect(rows).toContain('b')
    expect(rows).not.toContain('c\n')
    expect(text(sent[3])).toBe('c\r\n')
    pty.emit('d')
    expect(sent.at(-1)).toEqual({ type: 'output', data: 'd' })
  })

  it('pollSinks does nothing while the socket is still above the low mark', async () => {
    const { mgr, pty, sent, buffered } = remoteSetup()
    await settle()
    buffered.value = REMOTE_HIGH_MARK + 1
    pty.emit('a')
    buffered.value = REMOTE_LOW_MARK + 1
    mgr.pollSinks('t1')
    await settle()
    expect(sent.map((m) => m.type)).toEqual(['snapshot', 'output'])
  })
})
