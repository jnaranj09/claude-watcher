import { describe, it, expect } from 'vitest'
import { createPairing } from './pairing'

function setup(): { now: { t: number }; pairing: ReturnType<typeof createPairing> } {
  const now = { t: 1_000_000 }
  let n = 0
  const pairing = createPairing({
    now: () => now.t,
    random: (size) => Buffer.alloc(size, ++n)
  })
  return { now, pairing }
}

describe('createPairing', () => {
  it('start returns a 32-byte hex code that expires 120 s later', () => {
    const { pairing } = setup()
    const { code, expiresAt } = pairing.start()
    expect(code).toMatch(/^[0-9a-f]{64}$/)
    expect(expiresAt).toBe(1_000_000 + 120_000)
  })

  it('a code works once and expires after 120 s', () => {
    const { now, pairing } = setup()
    const first = pairing.start().code
    expect(pairing.claim(first)).toBe('ok')
    expect(pairing.claim(first)).toBe('invalid')
    const second = pairing.start().code
    now.t += 119_999
    expect(pairing.claim(second)).toBe('ok')
    const third = pairing.start().code
    now.t += 120_000
    expect(pairing.claim(third)).toBe('invalid')
  })

  it('a wrong code is invalid and does not burn the live one (no lockout)', () => {
    const { pairing } = setup()
    const { code } = pairing.start()
    expect(pairing.claim('0'.repeat(64))).toBe('invalid')
    expect(pairing.claim('')).toBe('invalid')
    expect(pairing.claim(code)).toBe('ok')
  })

  it('a new start replaces the pending code', () => {
    const { pairing } = setup()
    const old = pairing.start().code
    const fresh = pairing.start().code
    expect(pairing.claim(old)).toBe('invalid')
    expect(pairing.claim(fresh)).toBe('ok')
  })

  it('with no code started every claim is invalid', () => {
    const { pairing } = setup()
    expect(pairing.claim('anything')).toBe('invalid')
  })

  it('cancel drops the pending code', () => {
    const { pairing } = setup()
    const { code } = pairing.start()
    pairing.cancel()
    expect(pairing.claim(code)).toBe('invalid')
  })
})
