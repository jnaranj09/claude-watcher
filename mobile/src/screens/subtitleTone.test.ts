import { describe, expect, it } from 'vitest'
import { subtitleTone } from './sessionModel'

describe('subtitleTone (the terminal top bar: the status word under the name)', () => {
  it.each([
    ['needs-you', 'needsInk'],
    ['working', 'working'],
    ['idle', 'onVar']
  ] as const)('a %s session while connected is coloured %s', (column, tone) => {
    expect(subtitleTone(column, true)).toBe(tone)
  })

  it.each(['needs-you', 'working', 'idle'] as const)(
    'a %s session while not connected is grey (no status is drawn as live)',
    (column) => {
      expect(subtitleTone(column, false)).toBe('onVar')
    }
  )
})
