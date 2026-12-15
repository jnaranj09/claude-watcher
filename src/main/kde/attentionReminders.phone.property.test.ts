// F12 invariant I2 (LOCKED — spec 2026-12-15-phone-reminders-design.md): per series (one session
// id), the phone feed gets exactly `reminderCount` reminders, at the desktop's offsets
// (`reminderOffsetsMinutes`), for every count and first delay the settings allow. Time is the
// fake queue (src/__fixtures__/fakeTimers.ts); the series and the sink are the real ones.
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { createAttentionReminders } from './attentionReminders'
import { createReminderSink } from './reminderSink'
import { reminderOffsetsMinutes } from '../../shared/attention/reminderSchedule'
import { REMINDER_COUNT_MAX, REMINDER_FIRST_DELAY_OPTIONS } from '../../shared/schemas/settings'
import type { Session } from '../../shared/schemas/session'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { createFakeTimers } from '../../__fixtures__/fakeTimers'
import { reducerUpdated } from '../../__fixtures__/watchEvents'

const START = 1_750_000_000_000
const MIN = 60_000
const ID = 'eeee6666-0000-4000-8000-000000000003'

describe('I2 — the phone gets the desktop series, no more', () => {
  it('for any allowed count and first delay, the phone feed fires count times at the desktop offsets', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: REMINDER_COUNT_MAX }),
        fc.constantFrom(...REMINDER_FIRST_DELAY_OPTIONS),
        (count, delay) => {
          const clock = createFakeTimers(START)
          const phone: number[] = []
          const reminders = createAttentionReminders({
            now: clock.now,
            setTimer: clock.setTimer,
            clearTimer: clock.clearTimer,
            getSettings: () => ({ reminderCount: count, reminderFirstDelayMinutes: delay }),
            getSession: (id) => launchedSession(id, { status: 'NeedsPermission' }),
            remind: createReminderSink({
              isLaunched: () => true,
              isViewing: () => false,
              notifier: { remind: () => undefined },
              send: () => undefined,
              isDestroyed: () => false,
              log: () => undefined,
              toPhone: (_session: Session, info: { waitedMs: number }) =>
                void phone.push(info.waitedMs)
            }),
            log: () => undefined
          })
          reminders.onDelta(reducerUpdated(ID, { status: 'NeedsPermission' }))
          clock.advance(delay * 2 ** (count + 1) * MIN)
          reminders.dispose()
          expect(phone.map((ms) => ms / MIN)).toEqual(reminderOffsetsMinutes(count, delay))
        }
      ),
      { numRuns: 100 }
    )
  })
})
