// A pending resync rejects `not_connected` when the client is disconnected or disposed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from './client'
import { createFakeNative } from './fakeNative'
import { INITIAL_CONNECTION, useConnectionStore } from './state'
import { RpcError } from './rpc'
import { PROTOCOL_VERSION } from '@shared/remote/protocol'

const welcomeOk = JSON.stringify({
  type: 'welcome',
  ok: true,
  protocolVersion: PROTOCOL_VERSION,
  appVersion: '9'
})
const snapshot = JSON.stringify({ type: 'state.snapshot', sessions: [] })

function rig() {
  const native = createFakeNative()
  const client = createClient({ native, appVersion: '0.1.0', log: vi.fn(), now: () => 42 })
  return { native, client }
}

function openRig() {
  const r = rig()
  r.client.connect({ url: 'u', token: 't' })
  r.native.emitState({ kind: 'open' })
  r.native.emitFrame(welcomeOk)
  r.native.emitFrame(snapshot) // the board the open's own hello brought
  r.native.sent.length = 0 // only what resync sends from here on
  return r
}

describe('client.resync ends with the client', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useConnectionStore.setState({ ...INITIAL_CONNECTION })
  })
  afterEach(() => vi.useRealTimers())

  it.each(['disconnect', 'dispose'] as const)('rejects not_connected on %s()', async (method) => {
    const { client } = openRig()
    const settled = client.resync().then(
      () => 'resolved' as const,
      (e: unknown) => e
    )
    client[method]()
    const result = await settled
    expect(result).toBeInstanceOf(RpcError)
    expect(result).toMatchObject({ code: 'not_connected', status: null })
  })
})
