import { describe, it, expect } from 'vitest'
import {
  RemotePairStartResultSchema,
  RemoteSetEnabledSchema,
  RemoteStateSchema,
  REMOTE_HEALTH_STATES
} from './remote'

describe('remote schemas', () => {
  it('RemoteStateSchema carries a health and a device, nothing else', () => {
    const device = { name: 'Pixel', pairedAt: 1, lastSeenAt: 2 }
    for (const health of REMOTE_HEALTH_STATES) {
      expect(RemoteStateSchema.safeParse({ health, device }).success).toBe(true)
      expect(RemoteStateSchema.safeParse({ health, device: null }).success).toBe(true)
    }
    expect(REMOTE_HEALTH_STATES).toEqual([
      'off',
      'starting',
      'listening',
      'no_tailscale',
      'port_in_use',
      'failed'
    ])
    expect(RemoteStateSchema.safeParse({ health: 'bogus', device: null }).success).toBe(false)
    expect(RemoteStateSchema.safeParse({ health: 'off', device: null, x: 1 }).success).toBe(false)
    // the token hash and the id never reach the renderer
    expect(
      RemoteStateSchema.safeParse({ health: 'off', device: { ...device, tokenSha256: 'a' } })
        .success
    ).toBe(false)
  })

  it('RemotePairStartResultSchema is the pairing offer or the one refusal', () => {
    expect(
      RemotePairStartResultSchema.safeParse({
        ok: true,
        host: '100.64.0.1',
        port: 9283,
        code: 'ab',
        expiresAt: 5
      }).success
    ).toBe(true)
    expect(
      RemotePairStartResultSchema.safeParse({ ok: false, code: 'remote_not_listening' }).success
    ).toBe(true)
    expect(RemotePairStartResultSchema.safeParse({ ok: false, code: 'other' }).success).toBe(false)
  })

  it('RemoteSetEnabledSchema is exactly { enabled: boolean }', () => {
    expect(RemoteSetEnabledSchema.safeParse({ enabled: true }).success).toBe(true)
    expect(RemoteSetEnabledSchema.safeParse({ enabled: 1 }).success).toBe(false)
    expect(RemoteSetEnabledSchema.safeParse({ enabled: true, port: 1 }).success).toBe(false)
    expect(RemoteSetEnabledSchema.safeParse(undefined).success).toBe(false)
  })
})
