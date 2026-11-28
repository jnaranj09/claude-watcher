// The per-socket remote session (spec 2026-11-25 §7) over the real remote server and a real `ws`
// client: hello and the version check, the snapshot, deltas, alerts and their phone skip rule,
// `view` (sink, size owner, viewer list), `input` for the viewed terminal only, `rpc` dispatch.
// The hub and the terminal manager are fakes; the transport is the real one.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeFakeContext } from '../api/testSupport'
import type { AttentionRaisedEvent, WatchEventsPayload } from '../../shared/ipc/contract'
import type { Sink } from '../pty/terminalSinks'
import {
  makeFakeHub,
  makeFakeTerminals,
  startTestRemote,
  type FakeHub,
  type TestRemote
} from './test/testRemote'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const SESSION = {
  id: 's1',
  sessionName: 'billing',
  projectPath: '/work/api',
  status: 'NeedsPermission',
  column: 'needs-you' as const,
  enteredColumnAt: 5,
  pid: 7,
  workspaceId: 'default',
  tagIds: [],
  terminalId: 't1'
}

/** A hub whose feeds a test can drive, and whose viewer calls it records. */
function hubRig(): {
  hub: FakeHub
  board: (p: WatchEventsPayload) => void
  raise: (e: AttentionRaisedEvent) => void
  viewers: unknown[]
  subscribers: () => number
} {
  const boardCbs = new Set<(p: WatchEventsPayload) => void>()
  const raisedCbs = new Set<(e: AttentionRaisedEvent) => void>()
  const viewers: unknown[] = []
  return {
    hub: makeFakeHub({
      remoteSessions: () => [SESSION],
      onBoardEvent: (cb) => {
        boardCbs.add(cb)
        return () => void boardCbs.delete(cb)
      },
      onRaised: (cb) => {
        raisedCbs.add(cb)
        return () => void raisedCbs.delete(cb)
      },
      setRemoteViewer: (v) => void viewers.push(v),
      terminalIdFor: (id) => (id === 's1' ? 't1' : null),
      sessionIdForTerminal: (t) => (t === 't1' ? 's1' : null)
    }),
    board: (p) => boardCbs.forEach((cb) => cb(p)),
    raise: (e) => raisedCbs.forEach((cb) => cb(e)),
    viewers,
    subscribers: () => boardCbs.size + raisedCbs.size
  }
}

const RAISED: AttentionRaisedEvent = {
  type: 'attention.raised',
  id: 's1',
  sessionName: 'billing',
  projectPath: '/work/api',
  status: 'NeedsPermission',
  pendingToolName: 'Bash',
  timestamp: 1
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 40))

describe('hello', () => {
  it('answers welcome, then the whole board as state.snapshot', async () => {
    const h = hubRig()
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub, hello: false })
    rig.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: '0.1.0' })
    expect(await rig.next('welcome')).toEqual({
      type: 'welcome',
      ok: true,
      protocolVersion: PROTOCOL_VERSION,
      appVersion: 'test'
    })
    expect((await rig.next('state.snapshot')).sessions).toEqual([SESSION])
  })

  it('a different protocol version is welcome ok:false and main closes', async () => {
    rig = await startTestRemote({ context: makeFakeContext().ctx, hello: false })
    rig.send({ type: 'hello', protocolVersion: 99, appVersion: 'x' })
    expect(await rig.next('welcome')).toEqual({
      type: 'welcome',
      ok: false,
      code: 'version_mismatch',
      protocolVersion: PROTOCOL_VERSION,
      appVersion: 'test'
    })
    expect(await rig.closed).toBe(1008)
  })

  it('any other frame before hello is bad_frame', async () => {
    rig = await startTestRemote({ context: makeFakeContext().ctx, hello: false })
    rig.send({ type: 'view', terminalId: null, cols: 50, rows: 20 })
    expect(await rig.next('error')).toEqual({ type: 'error', code: 'bad_frame', path: 'type' })
  })

  it('a second hello gets a fresh snapshot and does not double the subscriptions', async () => {
    const h = hubRig()
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub })
    const before = h.subscribers()
    rig.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    await rig.next('state.snapshot')
    expect(h.subscribers()).toBe(before)
  })
})

describe('bad frames', () => {
  it.each([
    ['not JSON', 'nope', '(root)'],
    ['an unknown type', JSON.stringify({ type: 'ping' }), 'type'],
    [
      'an extra key',
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x', z: 1 }),
      '(root)'
    ]
  ])('%s gets error bad_frame and the socket stays open', async (_n, text, path) => {
    rig = await startTestRemote({ context: makeFakeContext().ctx })
    rig.sendRaw(text)
    expect(await rig.next('error')).toEqual({ type: 'error', code: 'bad_frame', path })
    rig.send({ type: 'rpc', id: 'a', command: 'sessions.list', input: {} })
    expect((await rig.next('rpc.result')).ok).toBe(true)
  })

  it('a binary frame is bad_frame', async () => {
    rig = await startTestRemote({ context: makeFakeContext().ctx })
    rig.ws.send(Buffer.from('{"type":"hello"}'))
    expect((await rig.next('error')).code).toBe('bad_frame')
  })
})

describe('board and alerts', () => {
  it('forwards an enriched update with its terminalId, and a removal', async () => {
    const h = hubRig()
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub })
    const { terminalId: _t, ...card } = SESSION
    void _t
    h.board({ epoch: 1, event: { type: 'session.updated', ...card } })
    expect((await rig.next('state.delta')).delta).toEqual({ type: 'session.updated', ...SESSION })
    h.board({
      epoch: 2,
      event: { type: 'session.removed', id: 's1', sessionName: 'b', projectPath: '/w' }
    })
    expect((await rig.next('state.delta')).delta.type).toBe('session.removed')
  })

  it('drops an update for a session with no terminal', async () => {
    const h = hubRig()
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub })
    const { terminalId: _t, ...card } = SESSION
    void _t
    h.board({ epoch: 1, event: { type: 'session.updated', ...card, id: 'other' } })
    await settle()
    expect(rig.frames().some((f) => f.type === 'state.delta')).toBe(false)
  })

  it('sends an alert with the session name and the pending tool', async () => {
    const h = hubRig()
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub })
    h.raise(RAISED)
    expect(await rig.next('alert')).toEqual({
      type: 'alert',
      terminalId: 't1',
      sessionId: 's1',
      kind: 'needs-you',
      title: 'billing',
      body: 'Needs you: Bash'
    })
  })

  it('no alert for the terminal the phone is viewing, one for any other', async () => {
    const h = hubRig()
    const terminals = makeFakeTerminals({ has: () => true })
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub, terminals })
    rig.send({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    await settle()
    h.raise(RAISED)
    await settle()
    expect(rig.frames().some((f) => f.type === 'alert')).toBe(false)
    rig.send({ type: 'view', terminalId: null, cols: 50, rows: 20 })
    await settle()
    h.raise(RAISED)
    expect((await rig.next('alert')).sessionId).toBe('s1')
  })

  it('a socket that never said hello gets nothing from the feeds', async () => {
    const h = hubRig()
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub, hello: false })
    h.raise(RAISED)
    await settle()
    expect(rig.frames()).toEqual([])
  })
})

describe('view', () => {
  it('attaches a remote sink, makes the phone the viewer, and says who owns the size', async () => {
    const h = hubRig()
    const attached: Sink[] = []
    const terminals = makeFakeTerminals({
      has: () => true,
      sizeOwnerOf: (terminalId) => ({ terminalId, owner: 'phone', cols: 50, rows: 20 }),
      attachSink: (_t, sink) => {
        sink.state = 'buffering' // a terminal that has printed: the manager posts the screen later
        attached.push(sink)
        return true
      }
    })
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub, terminals })
    rig.send({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    expect(await rig.next('terminal.sizeOwner')).toMatchObject({
      owner: 'phone',
      cols: 50,
      rows: 20
    })
    expect(h.viewers.at(-1)).toMatchObject({ kind: 'remote', terminalId: 't1', cols: 50, rows: 20 })
    expect(attached).toHaveLength(1)
    // What the manager posts to the sink reaches the phone as frames.
    attached[0]?.post({ type: 'snapshot', data: 'SCREEN' })
    attached[0]?.post({ type: 'output', data: 'more' })
    attached[0]?.post({ type: 'exit', exitCode: 3 })
    expect(await rig.next('terminal.snapshot')).toEqual({
      type: 'terminal.snapshot',
      terminalId: 't1',
      data: 'SCREEN'
    })
    expect(await rig.next('terminal.output')).toEqual({
      type: 'terminal.output',
      terminalId: 't1',
      data: 'more'
    })
    expect(await rig.next('terminal.exit')).toEqual({
      type: 'terminal.exit',
      terminalId: 't1',
      exitCode: 3
    })
  })

  it('an unknown terminal, or one that is not a session terminal, is unknown_terminal', async () => {
    const h = hubRig()
    const terminals = makeFakeTerminals({ has: () => true })
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub, terminals })
    rig.send({ type: 'view', terminalId: 'plain-shell', cols: 50, rows: 20 })
    expect((await rig.next('error')).code).toBe('unknown_terminal')
    expect(h.viewers).toEqual([])
  })

  it('view null detaches and keeps the viewer with no terminal; a socket close clears it', async () => {
    const h = hubRig()
    const detached: Array<[string, string]> = []
    const terminals = makeFakeTerminals({
      has: () => true,
      detach: (t, s) => void detached.push([t, s])
    })
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: h.hub, terminals })
    rig.send({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    await settle()
    rig.send({ type: 'view', terminalId: null, cols: 40, rows: 10 })
    await settle()
    expect(h.viewers.at(-1)).toMatchObject({ kind: 'remote', terminalId: null, cols: 40, rows: 10 })
    expect(detached.at(-1)?.[0]).toBe('t1')
    rig.ws.close()
    await rig.closed
    await settle()
    expect(h.viewers.at(-1)).toBeNull()
    expect(h.subscribers()).toBe(0)
  })

  it('a stale or closed socket gives the size back to the desktop', async () => {
    const h = hubRig()
    const terminals = makeFakeTerminals({ has: () => true })
    rig = await startTestRemote({
      context: makeFakeContext().ctx,
      hub: h.hub,
      terminals,
      staleMs: 80
    })
    rig.send({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    await settle()
    expect(h.viewers.at(-1)).toMatchObject({ terminalId: 't1' })
    rig.ws.terminate() // the phone vanishes
    await rig.closed
    await settle()
    expect(h.viewers.at(-1)).toBeNull()
  })
})

describe('input', () => {
  it('types into the viewed terminal with source phone', async () => {
    const input = vi.fn(() => true)
    const terminals = makeFakeTerminals({ has: () => true, input })
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: hubRig().hub, terminals })
    rig.send({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    await settle()
    rig.send({ type: 'input', terminalId: 't1', data: '1' })
    await settle()
    expect(input).toHaveBeenCalledWith('t1', '1', 'phone')
  })

  it('input for a terminal the phone is not viewing is not_viewing and is not typed', async () => {
    const input = vi.fn(() => true)
    const terminals = makeFakeTerminals({ has: () => true, input })
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: hubRig().hub, terminals })
    rig.send({ type: 'input', terminalId: 't1', data: 'x' })
    expect((await rig.next('error')).code).toBe('not_viewing')
    rig.send({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    await settle()
    rig.send({ type: 'input', terminalId: 't2', data: 'x' })
    expect((await rig.next('error')).code).toBe('not_viewing')
    expect(input).not.toHaveBeenCalled()
  })

  it('after a revoke a frame already on the wire never reaches the terminal (T-P1)', async () => {
    const input = vi.fn(() => true)
    const terminals = makeFakeTerminals({ has: () => true, input })
    rig = await startTestRemote({ context: makeFakeContext().ctx, hub: hubRig().hub, terminals })
    rig.send({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    await settle()
    rig.send({ type: 'input', terminalId: 't1', data: 'rm -rf' })
    rig.server.revoke() // before the frame is read: the listeners go first
    expect(await rig.closed).toBe(4401)
    expect(input).not.toHaveBeenCalled()
  })
})

describe('rpc', () => {
  it('an unknown command is unknown_command', async () => {
    rig = await startTestRemote({ context: makeFakeContext().ctx })
    const r = await rig.rpc('sessions.explode')
    expect(r).toMatchObject({ ok: false, status: 404, code: 'unknown_command' })
  })

  it('a handler that throws answers internal and the socket lives on', async () => {
    const f = makeFakeContext()
    f.ctx.hub.remoteSessions = () => {
      throw new Error('secret path /home/x')
    }
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.list')
    expect(r).toEqual(expect.objectContaining({ ok: false, status: 500, code: 'internal' }))
    expect(JSON.stringify(r)).not.toContain('secret')
    expect((await rig.rpc('folders.recent')).ok).toBe(true)
  })

  it('an output that fails its schema is internal, never sent', async () => {
    const f = makeFakeContext({ recentFolders: new Array(11).fill('/x') })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('folders.recent')
    expect(r).toMatchObject({ ok: false, status: 500, code: 'internal' })
  })
})
