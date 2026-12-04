// An address OkHttp refuses never gets better: native reports `badUrl` and stops (step 8b review
// (c)). The phone shows it as `badAddress` (device pass D3-D5, `state.badAddress.test.ts`; 8c first
// showed it as `refused`, which the owner replaced with a blocking page).
import { describe, expect, it } from 'vitest'
import { NativeStateEventSchema } from './transport'

describe('badUrl', () => {
  it('is a native event', () => {
    expect(NativeStateEventSchema.safeParse({ kind: 'badUrl' }).success).toBe(true)
  })
})
