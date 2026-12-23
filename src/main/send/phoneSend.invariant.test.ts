// Invariant I2 of the phone's Chat Send (spec 2026-12-22 "Invariants"): through the phone's door
// (`'operator'`, ADR 0006), on a card that is NOT `Scripted`, claude reads the send's Enter only when
// its box holds exactly the sent text; a refusal presses no Enter. fast-check drives the REAL core
// against the fake claude of `sendGuard.invariant.test.ts`, at several terminal widths.
// LOCKED once approved (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createGuardedSend, type GuardedSendDeps, type SendResult } from './guardedSend'
import { createFakeClaude, type FakeClaude } from './test/fakeClaude'
import { RIG_TERMINAL } from './test/coreRig'

const TEXT = 'please also run the tests'
const POLL_MS = 50
const PROPERTY_TIMEOUT_MS = 30_000

type Event = 'step' | 'draw' | 'openDialog' | 'key' | 'tick' | 'deliver' | 'quiet'
const eventArb = fc.constantFrom<Event>('step', 'draw', 'openDialog', 'key', 'tick', 'deliver')
/** Before the send: `quiet` lets the 500 ms typing window pass while claude has not read the key yet,
 *  so only the exact-text check can stop the Enter. */
const beforeArb = fc.constantFrom<Event>('step', 'draw', 'openDialog', 'key', 'quiet')
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

interface World {
  fake: FakeClaude
  deps: GuardedSendDeps
  reads: Array<() => void>
  run: (e: Event) => void
}

function world(width: number): World {
  let t = 10_000
  let nextId = 0
  const timers = new Map<number, { at: number; fn: () => void }>()
  const reads: Array<() => void> = []
  const fake = createFakeClaude({ width, now: () => t })
  const deps: GuardedSendDeps = {
    card: (id) =>
      id === RIG_TERMINAL
        ? { scripted: false, status: 'WaitingForInput', questionOpen: false }
        : null,
    claudeVersion: () => ({ major: 2, minor: 1 }),
    readScreen: (_id, cb) => void reads.push(() => cb(fake.screen())),
    lastOperatorWriteAt: () => fake.lastOperatorWriteAt(),
    operatorWritesSince: (_id, since) => fake.operatorWritesSince(since),
    write: (_id, data) => {
      fake.write(data)
      return true
    },
    now: () => t,
    setTimeout: (fn, ms) => {
      timers.set(++nextId, { at: t + ms, fn })
      return nextId
    },
    clearTimeout: (handle) => void timers.delete(Number(handle)),
    log: () => undefined
  }
  const tick = (ms = POLL_MS): void => {
    t += ms
    for (const [id, e] of [...timers].filter(([, e]) => e.at <= t)) {
      timers.delete(id)
      e.fn()
    }
  }
  const run = (e: Event): void => {
    switch (e) {
      case 'step':
        return void fake.step()
      case 'draw':
        return fake.draw()
      case 'openDialog':
        return fake.openDialog()
      case 'key':
        return fake.operatorKey('x')
      case 'tick':
        return tick()
      case 'quiet':
        return tick(600)
      case 'deliver':
        return reads.shift()?.()
    }
  }
  return { fake, deps, reads, run }
}

/** One send through the phone's door under `schedule`, then claude catches up until it settles. */
async function drive(w: World, schedule: readonly Event[]): Promise<SendResult> {
  const core = createGuardedSend(w.deps)
  let result: SendResult | null = null
  void core.send(RIG_TERMINAL, TEXT, 'operator').then((r) => (result = r))
  for (const e of schedule) {
    await settle()
    w.run(e)
  }
  for (let guard = 0; result === null && guard < 1000; guard++) {
    w.run('tick')
    await settle()
    while (w.reads.length > 0) w.run('deliver')
    await settle()
    while (w.fake.step());
    w.fake.draw()
  }
  await settle()
  while (w.fake.step());
  core.dispose()
  if (result === null) throw new Error('the send never settled')
  return result
}

describe("I2: the phone's send presses Enter only on exactly its text", () => {
  it(
    'for any interleaving, at any width; a refusal presses no Enter',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(40, 45, 80, 120),
          fc.array(beforeArb, { maxLength: 4 }),
          fc.array(eventArb, { maxLength: 20 }),
          async (width, before, during) => {
            const w = world(width)
            for (const e of before) w.run(e)
            const result = await drive(w, during)
            expect(w.fake.enterLandedOn).toEqual(result.ok ? ['ours-only'] : [])
          }
        ),
        { numRuns: 500 }
      )
    },
    PROPERTY_TIMEOUT_MS
  )

  it('an unscripted card with an empty box and nobody typing gets the text, once', async () => {
    const w = world(45)
    expect(await drive(w, [])).toEqual({ ok: true })
    expect(w.fake.enterLandedOn).toEqual(['ours-only'])
  })

  it('a key claude reads only after the paste check never gets our Enter', async () => {
    const w = world(45)
    w.run('key')
    w.run('quiet')
    expect(await drive(w, [])).toEqual({ ok: false, code: 'send_left_in_box' })
    expect(w.fake.enterLandedOn).toEqual([])
  })
})
