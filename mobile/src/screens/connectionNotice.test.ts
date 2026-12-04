// What each connection state shows (spec §7 Goal 8; device pass D3-D5, owner picks): connected is a
// pill in the bar; `revoked`, `versionMismatch` and `badAddress` are a full page with one big
// action; `noAnswer`, `refused` and `connecting` are the compact banner card.
import { describe, expect, it } from 'vitest'
import { CONNECTION_STATES } from '../connection/state'
import { clockTime, connectionView } from './connectionNotice'

const at = (h: number, m: number): number => new Date(2026, 10, 26, h, m).getTime()

describe('connectionView', () => {
  it('no answer is a banner with the title, the detail, both times and Try again', () => {
    expect(connectionView('noAnswer', at(14, 2), at(14, 9))).toEqual({
      kind: 'banner',
      tone: 'info',
      title: "Can't reach the desktop",
      detail: 'It may be asleep, closed, or Phone access is off.',
      meta: 'Last contact 14:02 · Last tried 14:09',
      retry: true
    })
  })

  it('shows only the times it has', () => {
    expect(connectionView('noAnswer', at(14, 2), null)).toMatchObject({
      meta: 'Last contact 14:02'
    })
    expect(connectionView('noAnswer', null, at(14, 9))).toMatchObject({ meta: 'Last tried 14:09' })
    expect(connectionView('noAnswer', null, null)).toMatchObject({ meta: null })
  })

  it('refused uses the same banner, in the error tone', () => {
    expect(connectionView('refused', null, null)).toEqual({
      kind: 'banner',
      tone: 'error',
      title: 'The desktop refused the connection',
      detail: 'Check Phone access in desktop Settings → Phone.',
      meta: null,
      retry: true
    })
  })

  it('connecting uses the same banner, with no retry (it is already trying)', () => {
    expect(connectionView('connecting', null, null)).toEqual({
      kind: 'banner',
      tone: 'info',
      title: 'Connecting…',
      detail: null,
      meta: null,
      retry: false
    })
  })

  it.each([
    ['revoked', 'This device was removed', 'Pair again from the desktop.', true],
    ['badAddress', "Can't open the desktop's address", 'Pair again from the desktop.', true],
    ['versionMismatch', 'Update the phone app', "It must match the desktop's version.", false]
  ] as const)('%s is a full page', (state, title, detail, pair) => {
    expect(connectionView(state, null, null)).toEqual({ kind: 'page', title, detail, pair })
  })

  it.each(['notPaired', 'connected'] as const)('%s shows nothing in the body', (state) => {
    expect(connectionView(state, null, null)).toEqual({ kind: 'none' })
  })

  it('answers every connection state', () => {
    for (const state of CONNECTION_STATES)
      expect(() => connectionView(state, null, null)).not.toThrow()
  })
})

describe('clockTime', () => {
  it('pads hours and minutes', () => {
    expect(clockTime(new Date(2026, 0, 1, 9, 5).getTime())).toBe('09:05')
  })
})
