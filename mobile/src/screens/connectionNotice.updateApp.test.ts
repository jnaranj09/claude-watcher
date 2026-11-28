// The version-mismatch page names the older app (owner report 2026-11-27: a newer phone against an
// older desktop was told to update the phone).
import { describe, expect, it } from 'vitest'
import { connectionView } from './connectionNotice'

describe('the version-mismatch page', () => {
  it('asks to update the desktop when the desktop is the older side', () => {
    expect(connectionView('versionMismatch', null, null, 'desktop')).toEqual({
      kind: 'page',
      title: 'Update the desktop app',
      detail: 'The phone app is newer than the desktop.',
      pair: false
    })
  })

  it.each(['phone', null] as const)('asks to update the phone app when the side is %s', (side) => {
    expect(connectionView('versionMismatch', null, null, side)).toEqual({
      kind: 'page',
      title: 'Update the phone app',
      detail: "It must match the desktop's version.",
      pair: false
    })
  })
})
