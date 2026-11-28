// One device, one viewer slot shared by every socket (spec 2026-11-25 §4): a reconnecting phone's
// new socket sets the view, and the OLD socket's late close must not clear it (the desktop would
// take the size back while the phone is still looking).
import { describe, expect, it } from 'vitest'
import { makeFakeContext } from '../api/testSupport'
import { createTerminalManager } from '../pty/terminalManager'
import type { IPtyLike } from '../pty/ptyFactory'
import { createRemoteSessions } from './remoteSession'
import { makeFakeHub, makeFakeSocket, makeFakeTerminals } from './test/testRemote'
import { remoteCommands } from './commands'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'

describe('the viewer slot', () => {
  it("an old socket's close does not clear the view the new socket set", () => {
    const viewers: unknown[] = []
    const attach = createRemoteSessions({
      hub: makeFakeHub({
        setRemoteViewer: (v) => void viewers.push(v),
        sessionIdForTerminal: () => 's1'
      }),
      terminals: makeFakeTerminals({ has: () => true }),
      commands: remoteCommands,
      context: makeFakeContext().ctx,
      appVersion: 'test',
      log: () => undefined
    })
    const hello = JSON.stringify({
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      appVersion: 'x'
    })
    const view = JSON.stringify({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    const oldSocket = makeFakeSocket()
    attach(oldSocket, { id: 'dev', name: 'Pixel' })
    oldSocket.deliver(hello)
    oldSocket.deliver(view)
    const newSocket = makeFakeSocket()
    attach(newSocket, { id: 'dev', name: 'Pixel' })
    newSocket.deliver(hello)
    newSocket.deliver(view)
    const before = viewers.length

    oldSocket.emitClose() // the half-dead old socket finally goes
    expect(viewers).toHaveLength(before) // nothing cleared

    newSocket.emitClose()
    expect(viewers.at(-1)).toBeNull() // the socket that owns the view gives it back
  })
})

// Real manager, fake pty: the reconnect case. The old socket of the same device stays open until the
// stale close; the new socket views the same terminal. The old socket's late close must leave the
// new sink alone, and a replaced socket must not type.
describe('a reconnecting phone (old socket still open)', () => {
  function rig(): {
    emit: (d: string) => void
    written: string[]
    oldSocket: ReturnType<typeof makeFakeSocket>
    newSocket: ReturnType<typeof makeFakeSocket>
    hello: string
    view: string
  } {
    let dataCb: ((d: string) => void) | null = null
    const written: string[] = []
    const pty: IPtyLike = {
      pid: 7,
      onData: (cb) => {
        dataCb = cb
        return { dispose: () => undefined }
      },
      onExit: () => ({ dispose: () => undefined }),
      write: (d) => void written.push(d),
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
    const attach = createRemoteSessions({
      hub: makeFakeHub({ sessionIdForTerminal: () => 's1' }),
      terminals: manager,
      commands: remoteCommands,
      context: makeFakeContext().ctx,
      appVersion: 'test',
      log: () => undefined
    })
    const oldSocket = makeFakeSocket()
    const newSocket = makeFakeSocket()
    attach(oldSocket, { id: 'dev', name: 'Pixel' })
    attach(newSocket, { id: 'dev', name: 'Pixel' })
    return {
      emit: (d) => dataCb?.(d),
      written,
      oldSocket,
      newSocket,
      hello: JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' }),
      view: JSON.stringify({ type: 'view', terminalId: 't1', cols: 80, rows: 24 })
    }
  }
  const outputs = (s: ReturnType<typeof makeFakeSocket>): number =>
    s.frames().filter((f) => f.type === 'terminal.output').length

  it("the old socket's late close leaves the new socket's output flowing", () => {
    const r = rig()
    r.oldSocket.deliver(r.hello)
    r.oldSocket.deliver(r.view)
    r.newSocket.deliver(r.hello)
    r.newSocket.deliver(r.view)
    r.oldSocket.emitClose() // the stale close
    r.emit('still here\r\n')
    expect(outputs(r.newSocket)).toBe(1)
  })

  it('a replaced socket cannot type into the terminal; the new one can', () => {
    const r = rig()
    r.oldSocket.deliver(r.hello)
    r.oldSocket.deliver(r.view)
    r.newSocket.deliver(r.hello)
    r.newSocket.deliver(r.view)
    r.oldSocket.deliver(JSON.stringify({ type: 'input', terminalId: 't1', data: 'old' }))
    r.newSocket.deliver(JSON.stringify({ type: 'input', terminalId: 't1', data: 'new' }))
    expect(r.written).toEqual(['new'])
  })
})
