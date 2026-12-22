// Invariants I1 (the core part) and I2 of scripted sessions (spec 2026-12-21 "Invariants", approved
// by the owner at approve-spec). Owner task: Task 5 (the guarded send core, `guardedSend.ts`).
// I1: a send to a card that is not `scripted` never writes to its pty, whatever its status or the
//     text, and answers `session_not_scripted`.
// I2: when claude reads the send's `\r`, its input holds exactly our text and no dialog is open
//     with an empty box. fast-check drives the REAL core against a fake claude (`test/fakeClaude.ts`:
//     one FIFO pty, its own buffer, lazy draws, dialogs and operator keys) with an event at every
//     await and timer boundary; the fake records what each `\r` landed on as claude consumes it.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createGuardedSend, type GuardedSendDeps, type SendResult } from './guardedSend'
import { readInputLine } from './inputLine'
import { createFakeClaude, type FakeClaude } from './test/fakeClaude'
import { RIG_STATUSES, RIG_TERMINAL, stillCardDeps, validSendTextArb } from './test/coreRig'

const TERMINAL = RIG_TERMINAL
const TEXT = 'claim 3'
/** A 500-run async property gets room beyond Vitest's 5 s default. */
const PROPERTY_TIMEOUT_MS = 30_000
const POLL_MS = 50

/** A hand clock the core's `now`, `setTimeout` and `clearTimeout` run on (no real time). */
function handClock(start: number): {
  now: () => number
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
  advance: (ms: number) => void
} {
  let t = start
  let nextId = 0
  const timers = new Map<number, { at: number; fn: () => void }>()
  return {
    now: () => t,
    setTimeout: (fn, ms) => {
      const id = ++nextId
      timers.set(id, { at: t + ms, fn })
      return id
    },
    clearTimeout: (handle) => {
      timers.delete(Number(handle))
    },
    advance: (ms) => {
      t += ms
      const due = [...timers.entries()]
        .filter(([, e]) => e.at <= t)
        .sort((a, b) => a[1].at - b[1].at)
      for (const [id, e] of due) {
        timers.delete(id)
        e.fn()
      }
    }
  }
}

/** Every awaited continuation runs (a macrotask turn drains the microtask queue). */
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

// ── I1: no write to a card that is not scripted ─────────────────────────────────────────────────

describe('I1: the core never writes to a card that is not scripted', () => {
  it(
    'answers session_not_scripted with zero writes for any status and valid text',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...RIG_STATUSES),
          validSendTextArb,
          async (status, text) => {
            const writes: string[] = []
            // R1: `scripted` absent on the card is off; the deps' `card()` reports it as false.
            const core = createGuardedSend(stillCardDeps({ scripted: false, status, writes }))
            const result = await core.send(TERMINAL, text)
            core.dispose()
            expect(result).toEqual({ ok: false, code: 'session_not_scripted' })
            expect(writes).toEqual([])
          }
        ),
        { numRuns: 500 }
      )
    },
    PROPERTY_TIMEOUT_MS
  )

  it('the same deps with a scripted, ready card do write (the rig can see a write)', async () => {
    const writes: string[] = []
    const core = createGuardedSend(
      stillCardDeps({ scripted: true, status: 'WaitingForInput', writes })
    )
    await core.send(TERMINAL, TEXT)
    core.dispose()
    expect(writes[0]).toBe(`\x1b[200~${TEXT}\x1b[201~`)
  })
})

// ── the fake claude draws what the reader reads (keeps I2's fake honest) ────────────────────────

describe('the fake claude, read by the real input-line reader', () => {
  it('an idle claude reads as an empty box', () => {
    expect(readInputLine(createFakeClaude().screen())).toEqual({
      line: { kind: 'empty' },
      suggestionList: false
    })
  })

  it('a pasted text reads as a draft only once claude has drawn it (lazy draw)', () => {
    const fake = createFakeClaude()
    fake.write(`\x1b[200~${TEXT}\x1b[201~`)
    fake.step()
    expect(readInputLine(fake.screen()).line).toEqual({ kind: 'empty' })
    fake.draw()
    expect(readInputLine(fake.screen()).line).toEqual({ kind: 'draft', text: TEXT })
  })

  it('a dialog with an empty buffer draws no box (S4)', () => {
    const fake = createFakeClaude()
    fake.openDialog()
    fake.draw()
    expect(readInputLine(fake.screen()).line).toEqual({ kind: 'absent' })
  })

  it('a dialog with a draft under it reads as a dialog (S4)', () => {
    const fake = createFakeClaude()
    fake.openDialog()
    fake.operatorKey('x')
    fake.step()
    fake.draw()
    expect(readInputLine(fake.screen()).line).toEqual({ kind: 'dialog' })
  })
})

describe('the fake claude records what each send Enter lands on', () => {
  it.each([
    { label: 'our paste alone', events: ['paste', 'enter'], landed: ['ours-only'] },
    {
      label: 'an operator key before our paste',
      events: ['key', 'paste', 'enter'],
      landed: ['joined']
    },
    {
      label: 'an operator key after our paste',
      events: ['paste', 'key', 'enter'],
      landed: ['joined']
    },
    {
      label: 'an empty box under a dialog',
      events: ['dialog', 'enter'],
      landed: ['empty-under-dialog']
    },
    {
      label: 'our paste under a dialog (S5)',
      events: ['dialog', 'paste', 'enter'],
      landed: ['ours-only']
    },
    { label: 'our paste cleared by Ctrl+U', events: ['paste', 'clear', 'enter'], landed: ['empty'] }
  ])('$label', ({ events, landed }) => {
    const fake = createFakeClaude()
    for (const e of events) fakeEvent(fake, e)
    while (fake.step());
    expect(fake.enterLandedOn).toEqual(landed)
  })
})

function fakeEvent(fake: FakeClaude, e: string): void {
  switch (e) {
    case 'paste':
      return fake.write(`\x1b[200~${TEXT}\x1b[201~`)
    case 'enter':
      return fake.write('\r')
    case 'clear':
      return fake.write('\x15')
    case 'key':
      return fake.operatorKey('x')
    case 'dialog':
      return fake.openDialog()
  }
}

// ── I2: Enter lands only on exactly our text ────────────────────────────────────────────────────

type Event = 'step' | 'draw' | 'openDialog' | 'key' | 'tick' | 'deliver'
const eventArb = fc.constantFrom<Event>('step', 'draw', 'openDialog', 'key', 'tick', 'deliver')

interface World {
  fake: FakeClaude
  clock: ReturnType<typeof handClock>
  /** `readScreen` callbacks the core is waiting on: one is delivered per `deliver` event. */
  pendingReads: Array<() => void>
}

function i2World(): { world: World; deps: GuardedSendDeps } {
  const clock = handClock(10_000)
  const fake = createFakeClaude({ now: clock.now })
  const world: World = { fake, clock, pendingReads: [] }
  const deps: GuardedSendDeps = {
    // The hook lags: the card stays free whatever claude draws (the worst case for safety).
    card: (id) =>
      id === TERMINAL ? { scripted: true, status: 'WaitingForInput', questionOpen: false } : null,
    claudeVersion: () => ({ major: 2, minor: 1 }),
    readScreen: (_id, cb) => {
      world.pendingReads.push(() => cb(fake.disposed ? null : fake.screen()))
    },
    lastOperatorWriteAt: () => fake.lastOperatorWriteAt(),
    operatorWritesSince: (_id, t) => fake.operatorWritesSince(t),
    write: (_id, data) => {
      fake.write(data)
      return true
    },
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    log: () => undefined
  }
  return { world, deps }
}

function runEvent(world: World, e: Event): void {
  switch (e) {
    case 'step':
      world.fake.step()
      return
    case 'draw':
      return world.fake.draw()
    case 'openDialog':
      return world.fake.openDialog()
    case 'key':
      return world.fake.operatorKey('x')
    case 'tick':
      return world.clock.advance(POLL_MS)
    case 'deliver':
      world.pendingReads.shift()?.()
      return
  }
}

/** Run the schedule against one send, then let claude catch up and time pass until it settles;
 *  then claude reads every byte left in the pty, so every `\r` written has landed somewhere. */
async function drive(
  world: World,
  send: Promise<SendResult>,
  schedule: Event[]
): Promise<SendResult> {
  let result: SendResult | null = null
  void send.then((r) => (result = r))
  for (const e of schedule) {
    await settle()
    runEvent(world, e)
  }
  // The catch-up is the adversarial order: time passes and the core reads the screen as it was
  // drawn BEFORE claude reads what is queued, then claude catches up and draws.
  for (let guard = 0; result === null && guard < 1000; guard++) {
    world.clock.advance(POLL_MS)
    await settle()
    while (world.pendingReads.length > 0) runEvent(world, 'deliver')
    await settle()
    while (world.fake.step());
    world.fake.draw()
  }
  await settle()
  while (world.fake.step());
  // A send that never settles is a failure of its own, never mapped to a refusal.
  expect(result).not.toBeNull()
  if (result === null) throw new Error('the send never settled')
  return result
}

/** I2's statement for one run: every Enter landed on exactly our text; a success pressed exactly
 *  one, and a refusal pressed none (else a caller's retry would submit the text twice). */
function enterLandedSafely(fake: FakeClaude, result: SendResult): boolean {
  const allOurs = fake.enterLandedOn.every((x) => x === 'ours-only')
  return allOurs && fake.enterLandedOn.length === (result.ok ? 1 : 0)
}

describe('I2: the send presses Enter only on exactly our text', () => {
  it(
    'holds for any interleaving of claude, the mirror, a dialog, the operator and time; a refusal presses no Enter',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(eventArb, { maxLength: 3 }),
          fc.array(eventArb, { maxLength: 20 }),
          async (before, during) => {
            const { world, deps } = i2World()
            // Before the send: the operator may have typed, claude may have drawn or opened a dialog.
            for (const e of before) runEvent(world, e)
            const core = createGuardedSend(deps)
            const result = await drive(world, core.send(TERMINAL, TEXT), during)
            core.dispose()
            expect(world.fake.enterLandedOn.filter((x) => x !== 'ours-only')).toEqual([])
            expect(enterLandedSafely(world.fake, result)).toBe(true)
          }
        ),
        { numRuns: 500 }
      )
    },
    PROPERTY_TIMEOUT_MS
  )

  it('a cooperative claude with no operator gets the text sent with one Enter', async () => {
    const { world, deps } = i2World()
    const core = createGuardedSend(deps)
    const result = await drive(world, core.send(TERMINAL, TEXT), [])
    core.dispose()
    expect(result).toEqual({ ok: true })
    expect(world.fake.enterLandedOn).toEqual(['ours-only'])
  })
})
