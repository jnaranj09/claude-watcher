// The fake-phone hook exists only in the drive and e2e profiles (spec 2026-11-25 §4; the model is
// the smoke channels, `smoke/smokeIpc.ts`): any other profile registers nothing, and the handler
// parses its argument and sets or clears the hub's fake remote viewer.
import { describe, it, expect, vi } from 'vitest'
import { CH } from '../../shared/ipc/contract'
import type { ProfileName } from '../profile'
import type { SessionHub } from '../hub/sessionHub'
import { TEST_DEVICE_ID } from '../pty/testRemoteViewer'
import { registerDriveIpc } from './registerDriveIpc'
import type { TrustedIpc } from './trustedIpc'

type Handler = (event: unknown, raw: unknown) => unknown

function rig(
  profile: ProfileName,
  hub: Pick<SessionHub, 'setRemoteViewer'> | null
): Map<string, Handler> {
  const handlers = new Map<string, Handler>()
  const ipc = {
    handle: (channel: string, h: Handler) => handlers.set(channel, h),
    on: (channel: string, h: Handler) => handlers.set(channel, h)
  }
  registerDriveIpc(profile, {
    ipc: ipc as unknown as TrustedIpc,
    getHub: () => hub as SessionHub | null
  })
  return handlers
}

describe('registerDriveIpc', () => {
  it.each(['default', 'dev'] as const)('registers nothing in the %s profile', (profile) => {
    expect(rig(profile, { setRemoteViewer: vi.fn() }).size).toBe(0)
  })

  it.each(['drive', 'e2e'] as const)(
    'registers the fake-phone channel in the %s profile and sets a fake remote viewer',
    (profile) => {
      const hub = { setRemoteViewer: vi.fn() }
      const handler = rig(profile, hub).get(CH.driveFakePhoneView)
      handler?.({}, { terminalId: 't1', cols: 40, rows: 20 })
      expect(hub.setRemoteViewer).toHaveBeenCalledWith({
        kind: 'remote',
        deviceId: TEST_DEVICE_ID,
        terminalId: 't1',
        cols: 40,
        rows: 20
      })
      handler?.({}, { terminalId: null, cols: 40, rows: 20 })
      expect(hub.setRemoteViewer).toHaveBeenLastCalledWith(null)
    }
  )

  it('fails closed on a malformed argument and when there is no hub', () => {
    const hub = { setRemoteViewer: vi.fn() }
    const handler = rig('drive', hub).get(CH.driveFakePhoneView)
    expect(() => handler?.({}, { terminalId: 't1', cols: 0, rows: 20 })).toThrow()
    expect(() => handler?.({}, { terminalId: 't1', cols: 40, rows: 20, x: 1 })).toThrow()
    expect(hub.setRemoteViewer).not.toHaveBeenCalled()
    expect(() =>
      rig('drive', null).get(CH.driveFakePhoneView)?.({}, { terminalId: 't1', cols: 4, rows: 4 })
    ).toThrow()
  })
})
