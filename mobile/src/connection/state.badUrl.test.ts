// An address OkHttp refuses never gets better: native reports `badUrl` and stops (step 8b review
// (c)). It is the desktop refusing us in the only way left, so the phone shows `refused`.
import { describe, expect, it } from 'vitest'
import { INITIAL_CONNECTION, reduce } from './state'
import { NativeStateEventSchema } from './transport'

describe('badUrl', () => {
  it('is a native event', () => {
    expect(NativeStateEventSchema.safeParse({ kind: 'badUrl' }).success).toBe(true)
  })

  it.each(['connecting', 'noAnswer', 'refused'] as const)('moves %s to refused', (state) => {
    const prev = { ...INITIAL_CONNECTION, state }
    expect(reduce(prev, { type: 'transport', event: { kind: 'badUrl' } }, 1).state).toBe('refused')
  })

  it('does not leave a state that needs the phone to act, or notPaired', () => {
    for (const state of ['revoked', 'versionMismatch', 'notPaired'] as const) {
      const prev = { ...INITIAL_CONNECTION, state }
      expect(reduce(prev, { type: 'transport', event: { kind: 'badUrl' } }, 1).state).toBe(state)
    }
  })
})
