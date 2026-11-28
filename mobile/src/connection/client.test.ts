import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from './client'
import { createFakeNative } from './fakeNative'
import { INITIAL_CONNECTION, useConnectionStore } from './state'
import { PROTOCOL_VERSION } from '@shared/remote/protocol'

const welcomeOk = JSON.stringify({
  type: 'welcome',
  ok: true,
  protocolVersion: PROTOCOL_VERSION,
  appVersion: '9'
})

function rig() {
  const native = createFakeNative()
  const log = vi.fn()
  const client = createClient({ native, appVersion: '0.1.0', log, now: () => 42 })
  return { native, client, log }
}

describe('client', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useConnectionStore.setState({ ...INITIAL_CONNECTION })
  })
  afterEach(() => vi.useRealTimers())

  it('connect starts native with the token, the protocol version and the app version', () => {
    const { native, client } = rig()
    client.connect({ url: 'ws://100.64.0.1:9283/v1/remote', token: 'tok' })
    expect(native.started).toEqual([
      {
        url: 'ws://100.64.0.1:9283/v1/remote',
        token: 'tok',
        protocolVersion: PROTOCOL_VERSION,
        appVersion: '0.1.0'
      }
    ])
    expect(useConnectionStore.getState().state).toBe('connecting')
  })

  it('sends hello on every open, including a reconnect', () => {
    const { native, client } = rig()
    client.connect({ url: 'u', token: 't' })
    native.emitState({ kind: 'open' })
    native.emitState({ kind: 'closed', code: 1006 })
    native.emitState({ kind: 'open' })
    const hello = `{"type":"hello","protocolVersion":${PROTOCOL_VERSION},"appVersion":"0.1.0"}`
    expect(native.sent).toEqual([hello, hello])
  })

  it('welcome -> connected; welcome is not forwarded to frame listeners, the board frames are', () => {
    const { native, client } = rig()
    const seen: string[] = []
    client.onFrame((f) => seen.push(f.type))
    client.connect({ url: 'u', token: 't' })
    native.emitState({ kind: 'open' })
    native.emitFrame(welcomeOk)
    native.emitFrame(JSON.stringify({ type: 'state.snapshot', sessions: [] }))
    expect(useConnectionStore.getState().state).toBe('connected')
    expect(seen).toEqual(['state.snapshot'])
  })

  it('open with no welcome in 15 s -> noAnswer; a welcome before that cancels the timer', () => {
    const { native, client } = rig()
    client.connect({ url: 'u', token: 't' })
    native.emitState({ kind: 'open' })
    vi.advanceTimersByTime(15_000)
    expect(useConnectionStore.getState().state).toBe('noAnswer')
    expect(native.reconnects).toBe(1) // a half-open socket is dropped, not left to sit

    native.emitState({ kind: 'closed', code: 1006 })
    native.emitState({ kind: 'open' })
    native.emitFrame(welcomeOk)
    vi.advanceTimersByTime(60_000)
    expect(useConnectionStore.getState().state).toBe('connected')
  })

  it('a bad frame is dropped and logged by path and code only', () => {
    const { native, client, log } = rig()
    client.connect({ url: 'u', token: 't' })
    native.emitFrame(
      JSON.stringify({ type: 'terminal.output', terminalId: 't', data: 'SECRET', x: 1 })
    )
    expect(log).toHaveBeenCalledTimes(1)
    expect(String(log.mock.calls[0]?.[0])).not.toContain('SECRET')
    expect(String(log.mock.calls[0]?.[0])).toContain('code=bad_frame')
  })

  it('a bad native state event is dropped', () => {
    const { native, client, log } = rig()
    client.connect({ url: 'u', token: 't' })
    native.emitState({ kind: 'weird' })
    expect(log).toHaveBeenCalledTimes(1)
    expect(useConnectionStore.getState().state).toBe('connecting')
  })

  it('request sends an rpc frame, settles on rpc.result, and fails with rpc_timeout after 15 s', async () => {
    const { native, client } = rig()
    client.connect({ url: 'u', token: 't' })
    native.emitState({ kind: 'open' })
    native.emitFrame(welcomeOk)
    const ok = client.request('sessions.list', { query: {} })
    const sent = JSON.parse(native.sent.at(-1) ?? '{}') as {
      type: string
      id: string
      command: string
    }
    expect(sent).toMatchObject({ type: 'rpc', command: 'sessions.list' })
    native.emitFrame(JSON.stringify({ type: 'rpc.result', id: sent.id, ok: true, output: [1] }))
    await expect(ok).resolves.toEqual([1])

    const slow = client.request('sessions.list')
    const failure = expect(slow).rejects.toMatchObject({ code: 'rpc_timeout' })
    await vi.advanceTimersByTimeAsync(15_000)
    await failure
  })

  it('a dropped connection fails the pending rpc', async () => {
    const { native, client } = rig()
    client.connect({ url: 'u', token: 't' })
    native.emitState({ kind: 'open' })
    const p = client.request('x')
    native.emitState({ kind: 'closed', code: 1006 })
    await expect(p).rejects.toMatchObject({ code: 'not_connected' })
  })

  it('a native currentState that is not a known event is ignored, not trusted', () => {
    const { native, client, log } = rig()
    native.currentState = () => ({ kind: 'bogus' }) as never
    client.connect({ url: 'u', token: 't' })
    expect(native.sent).toHaveLength(0)
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('Android refusing the foreground service shows noAnswer and is logged by code only', () => {
    const { native, client, log } = rig()
    native.startResult = false
    client.connect({ url: 'ws://h/v1/remote', token: 'SECRET-TOKEN' })
    expect(useConnectionStore.getState().state).toBe('noAnswer')
    expect(String(log.mock.calls[0]?.[0])).toContain('code=service_start_refused')
    expect(String(log.mock.calls[0]?.[0])).not.toContain('SECRET-TOKEN')
  })

  it('greets when it attaches to a socket that is already open', () => {
    const { native, client } = rig()
    native.open = true
    client.connect({ url: 'u', token: 't' })
    expect(native.sent).toHaveLength(1)
  })

  it('disconnect stops native and shows notPaired', () => {
    const { native, client } = rig()
    client.connect({ url: 'u', token: 't' })
    client.disconnect()
    expect(native.stops).toBe(1)
    expect(useConnectionStore.getState().state).toBe('notPaired')
  })
})
