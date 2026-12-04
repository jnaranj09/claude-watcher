// Device pass D3-D5 (owner): an address OkHttp refuses is a state of its own, `badAddress`: it never
// gets better, so it is blocking (a full page, pair again), unlike `refused` (a passing banner).
// And a `Try again` is remembered (`lastTriedAt`), so the banner can say `Last tried <time>`.
import { describe, expect, it } from 'vitest'
import { CONNECTION_STATES, INITIAL_CONNECTION, reduce } from './state'

const T = 100

describe('badAddress', () => {
  it('is a connection state', () => {
    expect(CONNECTION_STATES).toContain('badAddress')
  })

  it.each(['connecting', 'noAnswer', 'refused'] as const)(
    'badUrl moves %s to badAddress',
    (state) => {
      const prev = { ...INITIAL_CONNECTION, state }
      expect(reduce(prev, { type: 'transport', event: { kind: 'badUrl' } }, T).state).toBe(
        'badAddress'
      )
    }
  )

  it('a retry does not leave it (native has stopped), and pairing again does', () => {
    const bad = { ...INITIAL_CONNECTION, state: 'badAddress' as const }
    expect(reduce(bad, { type: 'transport', event: { kind: 'connecting' } }, T).state).toBe(
      'badAddress'
    )
    expect(reduce(bad, { type: 'paired', hasToken: true }, T).state).toBe('connecting')
  })

  it('does not leave revoked or versionMismatch', () => {
    for (const state of ['revoked', 'versionMismatch'] as const) {
      const prev = { ...INITIAL_CONNECTION, state }
      expect(reduce(prev, { type: 'transport', event: { kind: 'badUrl' } }, T).state).toBe(state)
    }
  })
})

describe('lastTriedAt', () => {
  it('starts empty and is stamped by a tried input, keeping the state and the last contact', () => {
    expect(INITIAL_CONNECTION.lastTriedAt).toBeNull()
    const prev = { state: 'noAnswer' as const, lastContactAt: 50, lastTriedAt: null }
    expect(reduce(prev, { type: 'tried' }, T)).toEqual({
      state: 'noAnswer',
      lastContactAt: 50,
      lastTriedAt: T
    })
  })
})

describe('badAddress and notPaired', () => {
  it('no token wins: a badUrl event on a phone with no pairing stays notPaired', () => {
    expect(
      reduce(INITIAL_CONNECTION, { type: 'transport', event: { kind: 'badUrl' } }, T).state
    ).toBe('notPaired')
  })
})
