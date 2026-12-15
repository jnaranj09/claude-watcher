// F12 invariant I1, sink side (LOCKED — spec 2026-12-15-phone-reminders-design.md): the phone feed
// (`toPhone`) runs for every reminder of a LAUNCHED session, after the launched gate and before
// the desktop viewing gate. Looking at the session on the desktop stops the desktop popup only.
import { describe, it, expect } from 'vitest'
import { createReminderSink } from './reminderSink'
import type { ReminderInput } from './notifications'
import type { Session } from '../../shared/schemas/session'
import { launchedSession } from '../../__fixtures__/fakeSessions'

const ID = 'eeee6666-0000-4000-8000-000000000002'

function setup(over: { isLaunched?: boolean; isViewing?: boolean }): {
  sink: ReturnType<typeof createReminderSink>
  popups: ReminderInput[]
  phone: Array<{ id: string; waitedMs: number }>
} {
  const popups: ReminderInput[] = []
  const phone: Array<{ id: string; waitedMs: number }> = []
  const sink = createReminderSink({
    isLaunched: () => over.isLaunched ?? true,
    isViewing: () => over.isViewing ?? false,
    notifier: { remind: (input) => void popups.push(input) },
    send: () => undefined,
    isDestroyed: () => false,
    log: () => undefined,
    toPhone: (session: Session, info: { waitedMs: number }) =>
      void phone.push({ id: session.id, waitedMs: info.waitedMs })
  })
  return { sink, popups, phone }
}

const blocked = (): Session => launchedSession(ID, { status: 'NeedsPermission' })

describe('I1 — the reminder sink feeds the phone', () => {
  it('the desktop viewing the session stops the popup but not the phone feed', () => {
    const { sink, popups, phone } = setup({ isViewing: true })
    sink(blocked(), { waitedMs: 120_000 })
    expect(phone).toEqual([{ id: ID, waitedMs: 120_000 }])
    expect(popups).toHaveLength(0)
  })

  it('a session that was not launched reaches neither the phone nor the popup', () => {
    const { sink, popups, phone } = setup({ isLaunched: false })
    sink(blocked(), { waitedMs: 120_000 })
    expect(phone).toHaveLength(0)
    expect(popups).toHaveLength(0)
  })

  it('a launched session nobody views reaches both the phone and the popup, once each', () => {
    const { sink, popups, phone } = setup({})
    sink(blocked(), { waitedMs: 360_000 })
    expect(phone).toEqual([{ id: ID, waitedMs: 360_000 }])
    expect(popups).toHaveLength(1)
  })
})
