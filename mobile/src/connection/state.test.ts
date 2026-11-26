// One test per row of the spec §7 "Phone connection states" table, plus the transitions around them.
import { describe, expect, it } from 'vitest'
import {
  INITIAL_CONNECTION,
  reduce,
  useConnectionStore,
  type ConnectionInput,
  type ConnectionSnapshot
} from './state'
import type { NativeStateEvent } from './transport'

const T = 1_000
const paired: ConnectionSnapshot = { state: 'connecting', lastContactAt: null }
const connected: ConnectionSnapshot = { state: 'connected', lastContactAt: 500 }
const transport = (event: NativeStateEvent): ConnectionInput => ({ type: 'transport', event })
const welcome = (ok: boolean): ConnectionInput => ({
  type: 'frame',
  frame: ok
    ? { type: 'welcome', ok: true, protocolVersion: 1, appVersion: '2' }
    : { type: 'welcome', ok: false, code: 'version_mismatch' }
})

describe('connection states (spec §7 table)', () => {
  it('close code 4401 -> revoked', () => {
    expect(reduce(connected, transport({ kind: 'closed', code: 4401 }), T).state).toBe('revoked')
  })

  it('401 on upgrade while it holds a token -> revoked', () => {
    expect(reduce(paired, transport({ kind: 'upgradeRefused', status: 401 }), T).state).toBe(
      'revoked'
    )
  })

  it('welcome {ok:false, code:version_mismatch} -> versionMismatch', () => {
    expect(reduce(paired, welcome(false), T).state).toBe('versionMismatch')
  })

  it.each([403, 404, 500, 502])('HTTP %i on upgrade -> refused', (status) => {
    expect(reduce(paired, transport({ kind: 'upgradeRefused', status }), T).state).toBe('refused')
  })

  it('no TCP connection -> noAnswer', () => {
    expect(reduce(paired, transport({ kind: 'failed' }), T).state).toBe('noAnswer')
  })

  it('no welcome within the RPC timeout after the socket opened -> noAnswer', () => {
    const opened = reduce(paired, transport({ kind: 'open' }), T)
    expect(reduce(opened, { type: 'welcomeTimeout' }, T + 15_000).state).toBe('noAnswer')
  })

  it('no token stored -> notPaired', () => {
    expect(reduce(connected, { type: 'paired', hasToken: false }, T).state).toBe('notPaired')
    expect(INITIAL_CONNECTION.state).toBe('notPaired')
  })
})

describe('around the table', () => {
  it.each(['revoked', 'versionMismatch'] as const)(
    'a new pairing from %s starts connecting again',
    (state) => {
      const prev: ConnectionSnapshot = { state, lastContactAt: 5 }
      expect(reduce(prev, { type: 'paired', hasToken: true }, T).state).toBe('connecting')
    }
  )

  it('a token found moves notPaired to connecting, and a transport event before it changes nothing', () => {
    expect(reduce(INITIAL_CONNECTION, { type: 'paired', hasToken: true }, T).state).toBe(
      'connecting'
    )
    expect(reduce(INITIAL_CONNECTION, transport({ kind: 'failed' }), T)).toBe(INITIAL_CONNECTION)
  })

  it('open is still connecting; a welcome makes it connected and stamps the contact', () => {
    const opened = reduce(paired, transport({ kind: 'open' }), T)
    expect(opened).toEqual({ state: 'connecting', lastContactAt: T })
    expect(reduce(opened, welcome(true), T + 5)).toEqual({
      state: 'connected',
      lastContactAt: T + 5
    })
  })

  it('any other frame while connected stamps the last contact; before welcome it does not', () => {
    const frame: ConnectionInput = {
      type: 'frame',
      frame: { type: 'error', code: 'bad_frame' }
    }
    expect(reduce(connected, frame, T).lastContactAt).toBe(T)
    expect(reduce(paired, frame, T)).toBe(paired)
  })

  it.each([1001, 1006, 1013])(
    'close %i (desktop stopping, gone, not ready) -> noAnswer',
    (code) => {
      expect(reduce(connected, transport({ kind: 'closed', code }), T)).toEqual({
        state: 'noAnswer',
        lastContactAt: 500
      })
    }
  )

  it('close 1008 after a version mismatch stays versionMismatch', () => {
    const mismatch = reduce(paired, welcome(false), T)
    expect(reduce(mismatch, transport({ kind: 'closed', code: 1008 }), T).state).toBe(
      'versionMismatch'
    )
  })

  it('a retry after noAnswer or refused keeps the state on screen; connecting from connected shows it', () => {
    const away: ConnectionSnapshot = { state: 'noAnswer', lastContactAt: 5 }
    expect(reduce(away, transport({ kind: 'connecting' }), T)).toBe(away)
    expect(reduce(away, transport({ kind: 'failed' }), T)).toEqual(away)
    expect(reduce(connected, transport({ kind: 'connecting' }), T).state).toBe('connecting')
  })

  it('a welcome after noAnswer recovers; revoked and versionMismatch are not left by a late failure', () => {
    const away: ConnectionSnapshot = { state: 'noAnswer', lastContactAt: 5 }
    expect(reduce(away, welcome(true), T).state).toBe('connected')
    const revoked = reduce(connected, transport({ kind: 'closed', code: 4401 }), T)
    expect(reduce(revoked, transport({ kind: 'failed' }), T)).toBe(revoked)
    expect(reduce(revoked, transport({ kind: 'closed', code: 1006 }), T)).toBe(revoked)
  })

  it('a welcome timeout after connected changes nothing', () => {
    expect(reduce(connected, { type: 'welcomeTimeout' }, T)).toBe(connected)
  })

  it('the zustand store applies the same table', () => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION })
    useConnectionStore.getState().apply({ type: 'paired', hasToken: true }, T)
    useConnectionStore.getState().apply(transport({ kind: 'upgradeRefused', status: 404 }), T)
    expect(useConnectionStore.getState().state).toBe('refused')
  })
})
