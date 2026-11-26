// The phone's copies of the wire constants equal the desktop's (spec Constants).
import { describe, expect, it } from 'vitest'
import * as desktop from '../../../src/main/remote/remoteContract'
import { CLOSE_VERSION } from '@shared/remote/protocol'
import * as phone from './constants'

describe('wire constants', () => {
  it('match src/main/remote/remoteContract.ts', () => {
    expect(phone.REMOTE_WS_PATH).toBe(desktop.REMOTE_WS_PATH)
    expect(phone.REMOTE_PAIR_PATH).toBe(desktop.REMOTE_PAIR_PATH)
    expect(phone.CLOSE_REVOKED).toBe(desktop.CLOSE_REVOKED)
    expect(phone.CLOSE_VERSION_MISMATCH).toBe(CLOSE_VERSION)
  })

  it('the RPC timeout is the spec 15 s and main closes a version mismatch with 1008', () => {
    expect(phone.RPC_TIMEOUT_MS).toBe(15_000)
    expect(CLOSE_VERSION).toBe(1008)
  })
})
