// F12 invariants I1 (socket side), I3, I4, I8 (LOCKED — spec 2026-12-15-phone-reminders-design.md):
// each desktop reminder the hub feeds (`onReminded`) reaches the paired phone as ONE `alert` frame
// with the first alert's shape (`kind: 'needs-you'`, protocol unchanged), the phone's own skip rule
// (the terminal it views NOW), no path or tool detail, and one subscription per socket.
// Real remote server and `ws` client; the hub is a fake whose feeds the test drives.
import { afterEach, describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { makeFakeContext } from '../api/testSupport'
import type { AttentionRaisedEvent, WatchEventsPayload } from '../../shared/ipc/contract'
import { MainFrameSchema, PROTOCOL_VERSION, type MainFrame } from '../../shared/remote/protocol'
import { REMOTE_TERMS } from '../../shared/copy/remoteTerms'
import type { PhoneReminder } from '../hub/sessionEngine'
import {
  makeFakeHub,
  makeFakeTerminals,
  startTestRemote,
  type FakeHub,
  type TestRemote
} from './test/testRemote'

let rigs: TestRemote[] = []
afterEach(() => {
  for (const r of rigs) r.stop()
  rigs = []
})

/** A hub whose three feeds a test drives; `terminalIdFor` maps every id to `t-<id>`. */
function hubRig(): {
  hub: FakeHub
  remind: (e: PhoneReminder) => void
  viewers: unknown[]
  subscribers: () => number
} {
  const boardCbs = new Set<(p: WatchEventsPayload) => void>()
  const raisedCbs = new Set<(e: AttentionRaisedEvent) => void>()
  const remindedCbs = new Set<(e: PhoneReminder) => void>()
  const viewers: unknown[] = []
  return {
    hub: makeFakeHub({
      onBoardEvent: (cb) => {
        boardCbs.add(cb)
        return () => void boardCbs.delete(cb)
      },
      onRaised: (cb) => {
        raisedCbs.add(cb)
        return () => void raisedCbs.delete(cb)
      },
      onReminded: (cb: (e: PhoneReminder) => void) => {
        remindedCbs.add(cb)
        return () => void remindedCbs.delete(cb)
      },
      setRemoteViewer: (v) => void viewers.push(v),
      terminalIdFor: (id) => `t-${id}`,
      sessionIdForTerminal: (t) => (t.startsWith('t-') ? t.slice(2) : null)
    }),
    remind: (e) => remindedCbs.forEach((cb) => cb(e)),
    viewers,
    subscribers: () => boardCbs.size + raisedCbs.size + remindedCbs.size
  }
}

/** Wait (no fixed sleep) until `check` holds; fails after 2 s. */
async function until(check: () => boolean): Promise<void> {
  const end = Date.now() + 2000
  while (!check()) {
    expect(Date.now()).toBeLessThan(end)
    await new Promise((r) => setTimeout(r, 5))
  }
}

async function start(h: ReturnType<typeof hubRig>): Promise<TestRemote> {
  const rig = await startTestRemote({
    context: makeFakeContext().ctx,
    hub: h.hub,
    terminals: makeFakeTerminals({ has: () => true })
  })
  rigs.push(rig)
  await until(() => h.subscribers() > 0)
  return rig
}

/** Send a `view` and wait until the session recorded it as the hub's remote viewer. */
async function view(
  rig: TestRemote,
  h: ReturnType<typeof hubRig>,
  terminalId: string | null
): Promise<void> {
  const before = h.viewers.length
  rig.send({ type: 'view', terminalId, cols: 50, rows: 20 })
  await until(() => h.viewers.length > before)
}

const alerts = (rig: TestRemote): Array<Extract<MainFrame, { type: 'alert' }>> =>
  rig.frames().filter((f): f is Extract<MainFrame, { type: 'alert' }> => f.type === 'alert')

const reminder = (id: string, over: Partial<PhoneReminder> = {}): PhoneReminder => ({
  id,
  sessionName: 'billing',
  pendingToolName: 'Bash',
  waitedMs: 360_000,
  ...over
})

describe('I1 — the phone skip rule reads the terminal the phone views NOW', () => {
  it('one socket: skipped while viewing it, sent after leaving it or viewing another', async () => {
    const h = hubRig()
    const rig = await start(h)
    await view(rig, h, 't-s1')
    h.remind(reminder('s1', { sessionName: 'skipped' }))
    await view(rig, h, null)
    h.remind(reminder('s1', { sessionName: 'after-null' }))
    expect((await rig.next('alert')).title).toBe('after-null')
    await view(rig, h, 't-s2')
    h.remind(reminder('s1', { sessionName: 'other-view' }))
    expect((await rig.next('alert')).title).toBe('other-view')
    expect(alerts(rig).map((a) => a.title)).toEqual(['after-null', 'other-view'])
  })
})

describe('I3, I4 — one frame per reminder, the first alert shape, no path or detail', () => {
  it('for any name, tool and wait, each reminder gives exactly one valid needs-you alert', async () => {
    const h = hubRig()
    const rig = await start(h)
    let seq = 0
    await fc.assert(
      fc.asyncProperty(
        fc.string({ maxLength: 80 }),
        fc.option(fc.string({ minLength: 1, maxLength: 40 }), { nil: undefined }),
        fc.integer({ min: 0, max: 600 * 60_000 }),
        fc.integer({ min: 1, max: 3 }),
        async (sessionName, tool, waitedMs, n) => {
          const before = alerts(rig).length
          const ids: string[] = []
          for (let i = 0; i < n; i++) {
            const id = `s${seq++}`
            ids.push(id)
            h.remind({
              id,
              sessionName,
              waitedMs,
              ...(tool !== undefined ? { pendingToolName: tool } : {})
            })
          }
          const got: Array<Extract<MainFrame, { type: 'alert' }>> = []
          for (let i = 0; i < n; i++) got.push(await rig.next('alert'))
          expect(alerts(rig).length - before).toBe(n)
          expect(got.map((f) => f.sessionId)).toEqual(ids)
          for (const frame of got) {
            expect(MainFrameSchema.safeParse(frame).success).toBe(true)
            expect(frame.kind).toBe('needs-you')
            expect(Object.keys(frame).sort()).toEqual([
              'body',
              'kind',
              'sessionId',
              'terminalId',
              'title',
              'type'
            ])
            expect(frame.terminalId).toBe(`t-${frame.sessionId}`)
            expect(frame.title).toBe(sessionName)
            expect(frame.body).toBe(REMOTE_TERMS.reminderBody(tool, waitedMs))
          }
        }
      ),
      { numRuns: 50 }
    )
  })

  it('the protocol version is unchanged', () => {
    expect(PROTOCOL_VERSION).toBe(10)
  })
})

describe('I8 — one reminder subscription per socket', () => {
  it('a second hello keeps it, close removes it, and a new socket gets one alert per reminder', async () => {
    const h = hubRig()
    const first = await start(h)
    expect(h.subscribers()).toBe(3)
    first.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    await first.next('state.snapshot')
    expect(h.subscribers()).toBe(3)
    first.ws.close()
    await first.closed
    await until(() => h.subscribers() === 0)
    const second = await start(h)
    expect(h.subscribers()).toBe(3)
    h.remind(reminder('s1', { sessionName: 'once' }))
    expect((await second.next('alert')).title).toBe('once')
    h.remind(reminder('s1', { sessionName: 'marker' }))
    expect((await second.next('alert')).title).toBe('marker')
    expect(alerts(second).map((a) => a.title)).toEqual(['once', 'marker'])
  })
})
