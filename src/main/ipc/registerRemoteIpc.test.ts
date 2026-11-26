// The phone remote's four channels (spec 2026-11-25 §5, §6): state, set-enabled, pair-start,
// revoke. The untrusted argument is parsed at the boundary and a bad one throws.
import { describe, it, expect, vi } from 'vitest'
import { CH } from '../../shared/ipc/contract'
import type { RemoteState } from '../../shared/schemas/remote'
import { registerRemoteIpc, type RemoteApi } from './registerRemoteIpc'
import type { TrustedIpc } from './trustedIpc'

type Handler = (event: unknown, raw?: unknown) => unknown

const STATE: RemoteState = { health: 'off', device: null }

function rig(): { handlers: Map<string, Handler>; api: RemoteApi } {
  const handlers = new Map<string, Handler>()
  const ipc = { handle: (c: string, h: Handler) => handlers.set(c, h), on: vi.fn() }
  const api: RemoteApi = {
    state: vi.fn(() => STATE),
    setEnabled: vi.fn(() => STATE),
    pairStart: vi.fn(() => ({ ok: false as const, code: 'remote_not_listening' as const })),
    revoke: vi.fn()
  }
  registerRemoteIpc(ipc as unknown as TrustedIpc, api)
  return { handlers, api }
}

describe('registerRemoteIpc', () => {
  it('registers exactly the four remote channels', () => {
    expect([...rig().handlers.keys()].sort()).toEqual(
      [CH.remoteState, CH.remoteSetEnabled, CH.remotePairStart, CH.remoteRevoke].sort()
    )
  })

  it('state, pair-start and revoke pass straight through', async () => {
    const { handlers, api } = rig()
    expect(handlers.get(CH.remoteState)?.({})).toEqual(STATE)
    expect(handlers.get(CH.remotePairStart)?.({})).toEqual({
      ok: false,
      code: 'remote_not_listening'
    })
    handlers.get(CH.remoteRevoke)?.({})
    expect(api.revoke).toHaveBeenCalledOnce()
  })

  it('set-enabled parses { enabled } and returns the new state', () => {
    const { handlers, api } = rig()
    expect(handlers.get(CH.remoteSetEnabled)?.({}, { enabled: true })).toEqual(STATE)
    expect(api.setEnabled).toHaveBeenCalledWith(true)
  })

  it('set-enabled throws on a bad argument and calls nothing', () => {
    const { handlers, api } = rig()
    for (const bad of [undefined, null, {}, { enabled: 'yes' }, { enabled: true, port: 1 }]) {
      expect(() => handlers.get(CH.remoteSetEnabled)?.({}, bad)).toThrow()
    }
    expect(api.setEnabled).not.toHaveBeenCalled()
  })
})
