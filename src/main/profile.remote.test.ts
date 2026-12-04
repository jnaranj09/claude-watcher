import { describe, it, expect } from 'vitest'
import { REMOTE_PORTS, DEFAULT_PROFILE, DEV_PROFILE, DRIVE_PROFILE, E2E_PROFILE } from './profile'

describe('REMOTE_PORTS', () => {
  it('has one remote port per profile, next to the API port, never the hook or API port', () => {
    expect(REMOTE_PORTS).toEqual({ default: 9283, dev: 19283, drive: 29283, e2e: 39283 })
    for (const p of [DEFAULT_PROFILE, DEV_PROFILE, DRIVE_PROFILE, E2E_PROFILE]) {
      expect(REMOTE_PORTS[p.name]).not.toBe(p.hookPort)
      expect(REMOTE_PORTS[p.name]).not.toBe(p.apiPort)
    }
  })
})
