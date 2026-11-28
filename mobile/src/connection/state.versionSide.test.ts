// Which app a version mismatch asks to update: the older side, from the desktop's version in its
// `welcome {ok:false}` frame.
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION } from '@shared/remote/protocol'
import { reduce, type ConnectionInput, type ConnectionSnapshot } from './state'

const T = 1_000
const connecting: ConnectionSnapshot = { state: 'connecting', lastContactAt: null }
const mismatch = (protocolVersion?: number): ConnectionInput => ({
  type: 'frame',
  frame: {
    type: 'welcome',
    ok: false,
    code: 'version_mismatch',
    ...(protocolVersion === undefined ? {} : { protocolVersion, appVersion: '9.9.9' })
  }
})

describe('version mismatch: which app to update', () => {
  it('a desktop on a newer protocol asks to update the phone', () => {
    expect(reduce(connecting, mismatch(PROTOCOL_VERSION + 1), T).updateApp).toBe('phone')
  })

  it('a desktop on an older protocol asks to update the desktop', () => {
    expect(reduce(connecting, mismatch(PROTOCOL_VERSION - 1), T).updateApp).toBe('desktop')
  })

  it('a desktop that sends no version (from before it sent one) is the older side', () => {
    expect(reduce(connecting, mismatch(), T).updateApp).toBe('desktop')
  })

  it('the 1008 close after the frame keeps the side the frame gave', () => {
    const after = reduce(connecting, mismatch(PROTOCOL_VERSION + 1), T)
    expect(reduce(after, { type: 'transport', event: { kind: 'closed', code: 1008 } }, T)).toBe(
      after
    )
  })

  it('a 1008 close with no frame before it cannot tell (no stale side)', () => {
    const stale: ConnectionSnapshot = {
      state: 'connecting',
      lastContactAt: null,
      updateApp: 'desktop'
    }
    expect(
      reduce(stale, { type: 'transport', event: { kind: 'closed', code: 1008 } }, T).updateApp
    ).toBeNull()
  })
})
