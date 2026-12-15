// F12 invariant I5 (LOCKED — spec 2026-12-15-phone-reminders-design.md): the desktop reminder
// popup and the phone reminder body show the same wait words for the same wait. Both read them
// from ONE owner, `reminderWaitSuffix`; this test reads both sides, so a reword or a different
// rounding on either side turns it red.
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { buildReminderContent } from './notifications'
import { reminderWaitSuffix } from '../../shared/attention/reminderSchedule'
import { REMOTE_TERMS } from '../../shared/copy/remoteTerms'

const ID = 'eeee6666-0000-4000-8000-000000000001'

describe('I5 — the reminder wait words, desktop and phone', () => {
  it('for any wait, the desktop body holds the suffix and the phone body ends with it', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 600 * 60_000 }),
        fc.option(fc.constantFrom('Bash', 'Edit'), { nil: undefined }),
        fc.option(fc.constant('ls -la'), { nil: undefined }),
        (waitedMs, tool, detail) => {
          const suffix = reminderWaitSuffix(waitedMs)
          const desktop = buildReminderContent({
            id: ID,
            sessionName: 'proj',
            projectPath: '/home/u/proj',
            status: 'NeedsPermission',
            waitedMs,
            ...(tool !== undefined ? { pendingToolName: tool } : {}),
            ...(detail !== undefined ? { pendingToolDetail: detail } : {})
          })
          expect(desktop.body).toContain(suffix)
          expect(REMOTE_TERMS.reminderBody(tool, waitedMs).endsWith(suffix)).toBe(true)
        }
      ),
      { numRuns: 300 }
    )
  })

  it.each([
    [120_000, ' · waiting 2 min'],
    [360_000, ' · waiting 6 min'],
    [390_000, ' · waiting 7 min'],
    [0, ' · waiting 0 min']
  ])('reminderWaitSuffix(%i) is %j (whole minutes, rounded)', (waitedMs, words) => {
    expect(reminderWaitSuffix(waitedMs)).toBe(words)
  })

  it('the phone body is the first alert body plus the wait words', () => {
    expect(REMOTE_TERMS.reminderBody('Bash', 360_000)).toBe('Needs you: Bash · waiting 6 min')
    expect(REMOTE_TERMS.reminderBody(undefined, 360_000)).toBe('Needs you · waiting 6 min')
  })
})
