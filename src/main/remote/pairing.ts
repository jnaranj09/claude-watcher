// Pairing (spec 2026-11-25 §6): one pending code at a time, 32 random bytes, valid 120 s, used
// once. A wrong, used or expired code answers the same `invalid`, so a caller learns nothing.
// There is NO lockout on purpose: a guess cannot succeed in 120 s, and a lockout would let any
// tailnet peer block pairing. The code is held in memory only and never logged.
import { randomBytes } from 'node:crypto'
import { secretsEqual } from '../net/requestGuards'
import { PAIR_CODE_TTL_MS, REMOTE_SECRET_BYTES } from './remoteContract'

export interface Pairing {
  /** A fresh code, replacing any pending one. */
  start(): { code: string; expiresAt: number }
  /** `ok` burns the pending code. Anything else changes nothing. */
  claim(code: string): 'ok' | 'invalid'
  /** Drop the pending code (the server closed). */
  cancel(): void
}

export function createPairing(opts: {
  now: () => number
  /** Injected for determinism; defaults to `crypto.randomBytes`. */
  random?: (size: number) => Buffer
}): Pairing {
  const random = opts.random ?? randomBytes
  let pending: { code: string; expiresAt: number } | null = null

  return {
    start() {
      const code = random(REMOTE_SECRET_BYTES).toString('hex')
      pending = { code, expiresAt: opts.now() + PAIR_CODE_TTL_MS }
      return { ...pending }
    },
    claim(code) {
      const entry = pending
      if (entry === null) return 'invalid'
      if (opts.now() >= entry.expiresAt) {
        pending = null
        return 'invalid'
      }
      if (!secretsEqual(code, entry.code)) return 'invalid'
      pending = null
      return 'ok'
    },
    cancel() {
      pending = null
    }
  }
}
