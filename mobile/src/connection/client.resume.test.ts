// The foreground retry (step 8b review, carried to 8c): when the app comes back and the connection
// is not up, the client tries again. After a refused foreground-service start native has stopped
// and no socket exists, so a plain reconnect does nothing: `resume` starts it again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from './client'
import { createFakeNative } from './fakeNative'
import { INITIAL_CONNECTION, useConnectionStore } from './state'

const welcomeOk = JSON.stringify({ type: 'welcome', ok: true, protocolVersion: 1, appVersion: '9' })
const CONFIG = { url: 'ws://100.64.0.1:9283/v1/remote', token: 'tok' }

function rig() {
  const native = createFakeNative()
  const client = createClient({ native, appVersion: '0.1.0', log: vi.fn(), now: () => 42 })
  return { native, client }
}

describe('client.resume', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useConnectionStore.setState({ ...INITIAL_CONNECTION })
  })
  afterEach(() => vi.useRealTimers())

  it('starts native again after a refused foreground-service start', () => {
    const { native, client } = rig()
    native.startResult = false
    client.connect(CONFIG)
    expect(useConnectionStore.getState().state).toBe('noAnswer')
    native.startResult = true
    client.resume()
    expect(native.started).toHaveLength(2)
    expect(native.started[1]).toMatchObject(CONFIG)
    // native retries from `noAnswer` without flicker; the state moves when the socket opens
    native.emitState({ kind: 'open' })
    native.emitFrame(welcomeOk)
    expect(useConnectionStore.getState().state).toBe('connected')
  })

  it('reconnects at once when the socket exists but is down', () => {
    const { native, client } = rig()
    client.connect(CONFIG)
    native.emitState({ kind: 'open' })
    native.emitState({ kind: 'closed', code: 1006 })
    // native still retries: its state is `closed`, not `stopped`
    native.currentState = () => ({ kind: 'closed', code: 1006 })
    client.resume()
    expect(native.reconnects).toBe(1)
    expect(native.started).toHaveLength(1)
  })

  it('does nothing while connected', () => {
    const { native, client } = rig()
    client.connect(CONFIG)
    native.emitState({ kind: 'open' })
    native.emitFrame(welcomeOk)
    client.resume()
    expect(native.reconnects).toBe(0)
    expect(native.started).toHaveLength(1)
  })

  it.each([
    ['revoked', { kind: 'closed', code: 4401 }],
    ['versionMismatch', { kind: 'closed', code: 1008 }]
  ])('does nothing in %s: the phone must act, a retry cannot help', (_state, event) => {
    const { native, client } = rig()
    client.connect(CONFIG)
    native.emitState({ kind: 'open' })
    native.emitState(event)
    client.resume()
    expect(native.reconnects).toBe(0)
    expect(native.started).toHaveLength(1)
  })

  it('does nothing before a first connect, and after disconnect', () => {
    const { native, client } = rig()
    client.resume()
    client.connect(CONFIG)
    client.disconnect()
    client.resume()
    expect(native.started).toHaveLength(1)
    expect(native.reconnects).toBe(0)
  })
})
