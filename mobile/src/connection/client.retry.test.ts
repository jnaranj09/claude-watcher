// `Try again` (device pass D4): it stamps `lastTriedAt` (the banner's `Last tried <time>`) and then
// resumes the connection. A state a retry cannot help (`badAddress`) only stamps nothing and does nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from './client'
import { createFakeNative } from './fakeNative'
import { INITIAL_CONNECTION, useConnectionStore } from './state'

const CONFIG = { url: 'ws://100.64.0.1:9283/v1/remote', token: 'tok' }

function rig() {
  const native = createFakeNative()
  const client = createClient({ native, appVersion: '0.1.0', log: vi.fn(), now: () => 777 })
  return { native, client }
}

describe('client.retry', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useConnectionStore.setState({ ...INITIAL_CONNECTION })
  })
  afterEach(() => vi.useRealTimers())

  it('stamps the time of the try and reconnects at once', () => {
    const { native, client } = rig()
    client.connect(CONFIG)
    native.emitState({ kind: 'open' })
    native.emitState({ kind: 'closed', code: 1006 })
    native.currentState = () => ({ kind: 'closed', code: 1006 })
    client.retry()
    expect(useConnectionStore.getState().lastTriedAt).toBe(777)
    expect(native.reconnects).toBe(1)
  })

  it('starts native again when it had stopped', () => {
    const { native, client } = rig()
    native.startResult = false
    client.connect(CONFIG)
    native.startResult = true
    client.retry()
    expect(native.started).toHaveLength(2)
    expect(useConnectionStore.getState().lastTriedAt).toBe(777)
  })

  it('does nothing in a state a retry cannot help (bad address): no stamp, no reconnect', () => {
    const { native, client } = rig()
    client.connect(CONFIG)
    native.emitState({ kind: 'badUrl' })
    client.retry()
    expect(useConnectionStore.getState().lastTriedAt).toBeNull()
    expect(native.reconnects).toBe(0)
    expect(native.started).toHaveLength(1)
  })
})
