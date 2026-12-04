// Step 4 review: nobody called `terminalManager.pollSinks` for a quiet pty, so a stalled remote sink
// whose socket had drained never got its snapshot until the pty happened to print again. The
// remote session polls while its sink is stalled. REAL terminal manager and mirror, a fake pty and
// a fake socket whose `bufferedAmount` the test sets.
import { describe, expect, it } from 'vitest'
import { createTerminalManager } from '../pty/terminalManager'
import { REMOTE_HIGH_MARK } from '../pty/terminalSinks'
import type { IPtyLike } from '../pty/ptyFactory'
import { makeFakeContext } from '../api/testSupport'
import { createRemoteSessions } from './remoteSession'
import { makeFakeHub, makeFakeSocket } from './test/testRemote'
import { remoteCommands } from './commands'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'

function rig(): {
  emit: (d: string) => void
  socket: ReturnType<typeof makeFakeSocket>
  manager: ReturnType<typeof createTerminalManager>
  polls: () => number
} {
  let dataCb: ((d: string) => void) | null = null
  const pty: IPtyLike = {
    pid: 7,
    onData: (cb) => {
      dataCb = cb
      return { dispose: () => undefined }
    },
    onExit: () => ({ dispose: () => undefined }),
    write: () => undefined,
    resize: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    kill: () => undefined
  }
  const manager = createTerminalManager({
    ptyFactory: () => pty,
    spawnDefaults: { file: '/bin/bash' },
    onExit: () => undefined,
    log: () => undefined
  })
  manager.spawn('t1', {}, 80, 24)
  let polls = 0
  const attach = createRemoteSessions({
    hub: makeFakeHub({ sessionIdForTerminal: () => 's1' }),
    terminals: {
      ...manager,
      pollSinks: (id) => {
        polls++
        manager.pollSinks(id)
      }
    },
    commands: remoteCommands,
    context: makeFakeContext().ctx,
    appVersion: 'test',
    log: () => undefined,
    pollMs: 10
  })
  const socket = makeFakeSocket()
  attach(socket, { id: 'dev', name: 'Pixel' })
  return { emit: (d) => dataCb?.(d), socket, manager, polls: () => polls }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('a stalled remote sink on a pty that prints nothing more', () => {
  it('gets a snapshot after the socket drains', async () => {
    const { emit, socket, polls } = rig()
    socket.deliver(
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    )
    emit('hello world\r\n')
    socket.deliver(JSON.stringify({ type: 'view', terminalId: 't1', cols: 80, rows: 24 }))
    await wait(30)
    const snapshots = (): number =>
      socket.frames().filter((f) => f.type === 'terminal.snapshot').length
    expect(snapshots()).toBe(1)

    // The socket backs up past the high mark while one more chunk goes out: the sink stalls.
    socket.bufferedAmount = REMOTE_HIGH_MARK + 1
    emit('one more line\r\n')
    expect(socket.frames().filter((f) => f.type === 'terminal.output')).toHaveLength(1)
    // The pty prints nothing more. The stalled sink posts nothing meanwhile.
    emit('dropped\r\n')
    expect(socket.frames().filter((f) => f.type === 'terminal.output')).toHaveLength(1)
    expect(snapshots()).toBe(1)

    // The socket drains: with no chunk to notice it, only the poll can give the fresh snapshot.
    socket.bufferedAmount = 0
    await wait(60)
    expect(snapshots()).toBe(2)
    expect(polls()).toBeGreaterThan(0)
  })

  it('stops polling once drained, and on close', async () => {
    const { emit, socket, polls } = rig()
    socket.deliver(
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    )
    emit('x\r\n')
    socket.deliver(JSON.stringify({ type: 'view', terminalId: 't1', cols: 80, rows: 24 }))
    await wait(30)
    socket.bufferedAmount = REMOTE_HIGH_MARK + 1
    emit('y\r\n')
    socket.bufferedAmount = 0
    await wait(60)
    const settled = polls()
    await wait(60)
    expect(polls()).toBe(settled) // drained: no timer left

    socket.bufferedAmount = REMOTE_HIGH_MARK + 1
    emit('z\r\n')
    socket.emitClose()
    const atClose = polls()
    await wait(60)
    expect(polls()).toBe(atClose) // closed: the timer is gone
  })

  it('does not poll a socket that never stalled', async () => {
    const { emit, socket, polls } = rig()
    socket.deliver(
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    )
    emit('x\r\n')
    socket.deliver(JSON.stringify({ type: 'view', terminalId: 't1', cols: 80, rows: 24 }))
    emit('more\r\n')
    await wait(60)
    expect(polls()).toBe(0)
  })

  it('a view of a terminal that has printed nothing still gets a terminal.snapshot (empty)', async () => {
    const { emit, socket } = rig()
    socket.deliver(
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    )
    socket.deliver(JSON.stringify({ type: 'view', terminalId: 't1', cols: 80, rows: 24 }))
    await wait(30)
    expect(socket.frames().filter((f) => f.type === 'terminal.snapshot')).toEqual([
      { type: 'terminal.snapshot', terminalId: 't1', data: '' }
    ])
    // Later output is still live, exactly once, after the snapshot.
    emit('first\r\n')
    const types = socket.frames().map((f) => f.type)
    expect(types.indexOf('terminal.snapshot')).toBeLessThan(types.indexOf('terminal.output'))
  })
})
