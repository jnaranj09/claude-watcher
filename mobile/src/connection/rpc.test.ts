import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRpc, RpcError } from './rpc'

describe('rpc', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('resolves with the output of the matching rpc.result', async () => {
    const sent: string[] = []
    const rpc = createRpc({
      send: (id) => (sent.push(id), true),
      newId: () => 'a'
    })
    const p = rpc.call('sessions.list')
    rpc.settle('a', { ok: true, output: { n: 1 } })
    await expect(p).resolves.toEqual({ n: 1 })
    expect(rpc.pending()).toBe(0)
    expect(sent).toEqual(['a'])
  })

  it('rejects with main code, status and path on a failed result', async () => {
    const rpc = createRpc({ send: () => true, newId: () => 'a' })
    const p = rpc.call('x')
    rpc.settle('a', { ok: false, status: 400, code: 'arg_invalid', path: 'body.name' })
    await expect(p).rejects.toMatchObject({ code: 'arg_invalid', status: 400, path: 'body.name' })
  })

  it('times out after 15 s with rpc_timeout, and a late result is ignored', async () => {
    const rpc = createRpc({ send: () => true, newId: () => 'a' })
    const p = rpc.call('x')
    const failure = expect(p).rejects.toEqual(new RpcError('rpc_timeout', null))
    await vi.advanceTimersByTimeAsync(14_999)
    expect(rpc.pending()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await failure
    rpc.settle('a', { ok: true, output: 1 })
    expect(rpc.pending()).toBe(0)
  })

  it('fails at once with not_connected when the socket is not open', async () => {
    const rpc = createRpc({ send: () => false })
    await expect(rpc.call('x')).rejects.toMatchObject({ code: 'not_connected' })
    expect(rpc.pending()).toBe(0)
  })

  it('rejectAll fails every pending call when the connection drops', async () => {
    let n = 0
    const rpc = createRpc({ send: () => true, newId: () => `i${++n}` })
    const a = rpc.call('x')
    const b = rpc.call('y')
    rpc.rejectAll()
    await expect(a).rejects.toMatchObject({ code: 'not_connected' })
    await expect(b).rejects.toMatchObject({ code: 'not_connected' })
  })

  it('ignores a result for an unknown id', () => {
    const rpc = createRpc({ send: () => true })
    expect(() => rpc.settle('nope', { ok: true, output: 1 })).not.toThrow()
  })
})
