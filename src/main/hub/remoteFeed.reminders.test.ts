// F12 invariants I6 and I7 (LOCKED — spec 2026-12-15-phone-reminders-design.md): the real engine
// feeds every desktop reminder of a launched session to `hub.onReminded`, with the session's
// name, tool and wait only (never its path or tool detail), whether or not desktop popups are on;
// a throwing subscriber never stops the others, the popup, the renderer push or the series.
// Real engine and reminder series; the desktop POPUP is an Electron `Notification` fake.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { CH } from '../../shared/ipc/contract'
import { DEFAULT_SETTINGS, type Settings } from '../../shared/schemas/settings'
import { createLaunchedSet } from '../pty/launchedSet'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import type { PhoneReminder } from './sessionEngine'
import { disposeHub, fakeWindow, ID, startHub } from './test/hubRig'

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

const MIN = 60_000
const FIRST = DEFAULT_SETTINGS.reminderFirstDelayMinutes * MIN

beforeEach(() => {
  shown.length = 0
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  disposeHub()
})

const settings = (over: Partial<Settings> = {}): { getSettingsStore: () => unknown } => ({
  getSettingsStore: () => ({ get: () => ({ ...DEFAULT_SETTINGS, ...over }) })
})

const blocked = (): ReturnType<typeof launchedSession> =>
  launchedSession(ID, {
    status: 'NeedsPermission',
    pendingToolName: 'Bash',
    pendingToolDetail: 'rm -rf /home/x/work/build',
    projectPath: '/home/x/work'
  })

describe('I7 — the engine feeds desktop reminders to onReminded', () => {
  it("a launched blocked session's reminder reaches onReminded with name, tool and wait only", async () => {
    const { hub } = await startHub(settings())
    const fed: PhoneReminder[] = []
    hub.onReminded((e: PhoneReminder) => void fed.push(e))
    hub.upsertLaunched(blocked())
    vi.advanceTimersByTime(FIRST)
    expect(fed).toEqual([
      {
        id: ID,
        sessionName: 'proj' /* launchedSession default */,
        pendingToolName: 'Bash',
        waitedMs: FIRST
      }
    ])
  })

  it('desktop popups off: the phone still gets the reminder, and no popup shows', async () => {
    const { hub } = await startHub(settings({ notificationsEnabled: false }))
    const fed: PhoneReminder[] = []
    hub.onReminded((e: PhoneReminder) => void fed.push(e))
    hub.upsertLaunched(blocked())
    shown.length = 0
    vi.advanceTimersByTime(FIRST)
    expect(fed).toHaveLength(1)
    expect(shown).toHaveLength(0)
  })

  it('a session that was not launched never reaches onReminded', async () => {
    const { hub } = await startHub({ ...settings(), launchedSet: createLaunchedSet() })
    const fed: PhoneReminder[] = []
    hub.onReminded((e: PhoneReminder) => void fed.push(e))
    hub.upsertLaunched(blocked())
    vi.advanceTimersByTime(FIRST * 4)
    expect(fed).toEqual([])
  })
})

describe('I6 — a throwing reminder subscriber is contained', () => {
  it('a throwing onReminded subscriber does not stop the other subscriber, the popup, the push or the series', async () => {
    const { hub } = await startHub(settings())
    const win = fakeWindow()
    hub.attachWindow(win.port)
    hub.onReminded(() => {
      throw new Error('boom')
    })
    const fed: PhoneReminder[] = []
    hub.onReminded((e: PhoneReminder) => void fed.push(e))
    hub.upsertLaunched(blocked())
    shown.length = 0
    vi.advanceTimersByTime(FIRST)
    expect(fed).toHaveLength(1)
    expect(win.sent.filter(([ch]) => ch === CH.attentionReminder)).toHaveLength(1)
    expect(shown).toHaveLength(1)
    vi.advanceTimersByTime(2 * FIRST)
    expect(fed).toHaveLength(2)
  })
})
