// LOCKED invariant tests (I1, phone-motion design D3): `resync()` resolves only on a
// `state.snapshot` that arrives after its `hello`. Do not change without the owner.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from './client'
import { createFakeNative } from './fakeNative'
import { INITIAL_CONNECTION, useConnectionStore } from './state'
import { RpcError } from './rpc'
import { motion } from '../ui/tokens'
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

const helloFrames = (sent: string[]): string[] =>
  sent.filter((s) => (JSON.parse(s) as { type: string }).type === 'hello')

/** Settles a promise into a record so a test can see "still pending". */
function track(p: Promise<void>): { state: 'pending' | 'resolved' | 'rejected'; error?: unknown } {
  const box: { state: 'pending' | 'resolved' | 'rejected'; error?: unknown } = { state: 'pending' }
  p.then(
    () => {
      box.state = 'resolved'
    },
    (e: unknown) => {
      box.state = 'rejected'
      box.error = e
    }
  )
  return box
}

const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0)
}

describe('client.resync (I1)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useConnectionStore.setState({ ...INITIAL_CONNECTION })
  })
  afterEach(() => vi.useRealTimers())

  it('sends exactly one hello frame per resync()', () => {
    const { native, client } = openRig()
    void client.resync().catch(() => undefined)
    expect(helloFrames(native.sent)).toHaveLength(1)
    expect(native.sent).toHaveLength(1)
  })

  it('resolves on a state.snapshot that arrives after the call, and the snapshot still reaches frame listeners (the board)', async () => {
    const { native, client } = openRig()
    const seen: string[] = []
    client.onFrame((f) => seen.push(f.type))
    const box = track(client.resync())
    await flush()
    expect(box.state).toBe('pending')
    native.emitFrame(snapshot)
    await flush()
    expect(box.state).toBe('resolved')
    expect(seen).toEqual(['state.snapshot'])
  })

  it('a snapshot delivered before the call does not count: still pending after it, resolved by the next', async () => {
    const { native, client } = openRig()
    native.emitFrame(snapshot) // before the call
    const box = track(client.resync())
    await flush()
    expect(box.state).toBe('pending')
    native.emitFrame(snapshot) // after the call
    await flush()
    expect(box.state).toBe('resolved')
  })

  it('a frame that is not a state.snapshot does not resolve it', async () => {
    const { native, client } = openRig()
    const box = track(client.resync())
    native.emitFrame(JSON.stringify({ type: 'terminal.output', terminalId: 't', data: 'x' }))
    await flush()
    expect(box.state).toBe('pending')
  })

  it('a second call while pending returns the same promise and sends no second hello', () => {
    const { native, client } = openRig()
    const first = client.resync()
    first.catch(() => undefined)
    const second = client.resync()
    second.catch(() => undefined)
    expect(second).toBe(first)
    expect(helloFrames(native.sent)).toHaveLength(1)
  })

  it('after it settles, a new call is a new resync with its own hello', async () => {
    const { native, client } = openRig()
    const first = client.resync()
    native.emitFrame(snapshot)
    await first
    const second = client.resync()
    second.catch(() => undefined)
    expect(second).not.toBe(first)
    expect(helloFrames(native.sent)).toHaveLength(2)
    native.emitFrame(snapshot)
    await second
  })

  it('rejects not_connected when the socket is not open at the call', async () => {
    const { client } = rig()
    client.connect({ url: 'u', token: 't' }) // started, never opened
    const box = track(client.resync())
    await flush()
    expect(box.state).toBe('rejected')
    expect(box.error).toBeInstanceOf(RpcError)
    expect(box.error).toMatchObject({ code: 'not_connected', status: null })
  })

  it('rejects not_connected when the state leaves open before the snapshot', async () => {
    const { native, client } = openRig()
    const box = track(client.resync())
    native.emitState({ kind: 'closed', code: 1006 })
    await flush()
    expect(box.state).toBe('rejected')
    expect(box.error).toBeInstanceOf(RpcError)
    expect(box.error).toMatchObject({ code: 'not_connected', status: null })
  })

  it('after a close rejected it, a reopen then resync() sends a new hello and a fresh pending promise', async () => {
    const { native, client } = openRig()
    const first = client.resync()
    const firstBox = track(first)
    native.emitState({ kind: 'closed', code: 1006 })
    await flush()
    expect(firstBox.state).toBe('rejected')
    expect(firstBox.error).toMatchObject({ code: 'not_connected', status: null })
    native.emitState({ kind: 'open' })
    native.sent.length = 0
    const second = client.resync()
    expect(second).not.toBe(first)
    expect(helloFrames(native.sent)).toHaveLength(1)
    const secondBox = track(second)
    await flush()
    expect(secondBox.state).toBe('pending')
    native.emitFrame(snapshot)
    await flush()
    expect(secondBox.state).toBe('resolved')
  })

  it('rejects resync_timeout after motion.resyncTimeout with no snapshot', async () => {
    const { client } = openRig()
    const box = track(client.resync())
    await vi.advanceTimersByTimeAsync(motion.resyncTimeout - 1)
    expect(box.state).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    expect(box.state).toBe('rejected')
    expect(box.error).toBeInstanceOf(RpcError)
    expect(box.error).toMatchObject({ code: 'resync_timeout', status: null })
  })

  it('after a rejection the next call starts a fresh resync (nothing stays pending)', async () => {
    const { native, client } = openRig()
    const first = track(client.resync())
    await vi.advanceTimersByTimeAsync(motion.resyncTimeout)
    expect(first.state).toBe('rejected')
    native.sent.length = 0
    const second = track(client.resync())
    expect(helloFrames(native.sent)).toHaveLength(1)
    native.emitFrame(snapshot)
    await flush()
    expect(second.state).toBe('resolved')
  })

  it('a snapshot resolves it before the timeout and the timeout then does nothing', async () => {
    const { native, client } = openRig()
    const box = track(client.resync())
    native.emitFrame(snapshot)
    await vi.advanceTimersByTimeAsync(motion.resyncTimeout * 2)
    expect(box.state).toBe('resolved')
  })
})
