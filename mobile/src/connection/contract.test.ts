// The phone's copies of the wire constants equal the desktop's (spec Constants).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as desktop from '../../../src/main/remote/remoteContract'
import { CLOSE_VERSION } from '@shared/remote/protocol'
import * as phone from './constants'

const CLOSE_DECISION_KT = fileURLToPath(
  new URL(
    '../../modules/remote-service/android/src/main/java/expo/modules/remoteservice/CloseDecision.kt',
    import.meta.url
  )
)

/** `const val NAME = 1234` in the Kotlin source. */
function kotlinConst(name: string): number {
  const m = new RegExp(`const val ${name}\\s*=\\s*(\\d+)`).exec(
    readFileSync(CLOSE_DECISION_KT, 'utf8')
  )
  if (m === null) throw new Error(`${name} not found in CloseDecision.kt`)
  return Number(m[1])
}

describe('Kotlin close codes', () => {
  it('equal the desktop constants (the service stops on exactly these)', () => {
    expect(kotlinConst('CLOSE_REVOKED')).toBe(desktop.CLOSE_REVOKED)
    expect(kotlinConst('CLOSE_VERSION_MISMATCH')).toBe(CLOSE_VERSION)
  })
})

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
