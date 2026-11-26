import { describe, expect, it } from 'vitest'
import { CONNECTION_STATES } from '../connection/state'
import { clockTime, isStale, noticeFor } from './connectionNotice'

describe('noticeFor', () => {
  it('no answer says the Copy table words and the time of the last contact', () => {
    const at = new Date(2026, 10, 26, 14, 2).getTime()
    expect(noticeFor('noAnswer', at)).toEqual({
      lines: [
        "Can't reach the desktop. It may be asleep, closed, or Phone access is off.",
        'Last contact 14:02'
      ],
      tone: 'info'
    })
  })

  it('no answer before any contact has no time line', () => {
    expect(noticeFor('noAnswer', null)?.lines).toHaveLength(1)
  })

  it('refused says so and can retry', () => {
    expect(noticeFor('refused', null)).toEqual({
      lines: ['The desktop refused the connection.'],
      tone: 'error'
    })
  })

  it.each(['notPaired', 'connecting', 'connected', 'revoked', 'versionMismatch'] as const)(
    '%s has no banner',
    (state) => {
      expect(noticeFor(state, 1)).toBeNull()
    }
  )

  it('answers every connection state', () => {
    for (const state of CONNECTION_STATES) expect(() => noticeFor(state, null)).not.toThrow()
  })
})

describe('isStale', () => {
  it('is true only where the desktop is not answering', () => {
    expect(CONNECTION_STATES.filter(isStale)).toEqual(['noAnswer', 'refused'])
  })
})

describe('clockTime', () => {
  it('pads hours and minutes', () => {
    expect(clockTime(new Date(2026, 0, 1, 9, 5).getTime())).toBe('09:05')
  })
})
