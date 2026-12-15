// F12 I1 through the real engine (final-review finding Q1): looking at a blocked session on the
// DESKTOP stops the desktop reminder popup, never the phone's reminder feed. The sink test
// (`kde/reminderSink.phone.test.ts`) injects its own `toPhone`; this one runs the engine's wiring,
// so a desktop-viewing gate added around the engine's `toPhone` turns it red.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/schemas/settings'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import type { PhoneReminder } from './sessionEngine'
import { disposeHub, fakeWindow, ID, startHub, TERMINAL } from './test/hubRig'

const shown = vi.hoisted(() => [] as Array<{ title: string }>)
vi.mock('electron', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Notification: class {
    static isSupported(): boolean {
      return true
    }
    constructor(opts: { title: string }) {
      shown.push(opts)
    }
    show = vi.fn()
    on = vi.fn()
  }
}))

beforeEach(() => {
  shown.length = 0
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  disposeHub()
})

describe('I1 — the desktop viewing a session does not stop its phone reminders', () => {
  it('a session the focused desktop window shows still reaches onReminded, with no popup', async () => {
    const { hub } = await startHub({
      getSettingsStore: () => ({ get: () => DEFAULT_SETTINGS })
    })
    hub.attachWindow({ ...fakeWindow().port, isFocused: () => true })
    hub.setFocusedTerminal(TERMINAL)
    expect(hub.isViewingSession(ID)).toBe(true)
    const fed: PhoneReminder[] = []
    hub.onReminded((e: PhoneReminder) => void fed.push(e))
    hub.upsertLaunched(launchedSession(ID, { status: 'NeedsPermission', pendingToolName: 'Bash' }))
    shown.length = 0
    vi.advanceTimersByTime(DEFAULT_SETTINGS.reminderFirstDelayMinutes * 60_000)
    expect(fed.map((e) => e.id)).toEqual([ID])
    expect(shown).toHaveLength(0)
  })
})
