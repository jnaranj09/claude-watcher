// Invariant I4 of the phone's Stop (spec 2026-12-22 "Invariants", M3; model StopGuard): Stop writes
// exactly one Esc or nothing, never outside `Working` or with a question, a list or a dialog open, and
// never within 2 s of another write to that terminal (its own Esc counts). A second Esc on an idle
// claude clears the operator's draft.
// LOCKED once approved (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { ScreenRead } from './screenRead'
import { STOP_WINDOW_MS, createStopTurn } from './stopTurn'
import { createFakeClaude } from './test/fakeClaude'

const T = 'term-1'
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

function screenOf(kind: 'empty' | 'draft' | 'list' | 'dialog'): ScreenRead {
  const fake = createFakeClaude()
  if (kind === 'dialog') fake.openDialog()
  if (kind !== 'empty') fake.write(`\x1b[200~${kind === 'list' ? '/cost' : 'half typed'}\x1b[201~`)
  while (fake.step());
  fake.draw()
  return fake.screen()
}
const SCREENS = {
  empty: screenOf('empty'),
  draft: screenOf('draft'),
  list: screenOf('list'),
  dialog: screenOf('dialog')
}

const stepArb = fc.oneof(
  fc.record({ kind: fc.constant('tap' as const) }),
  fc.record({ kind: fc.constant('deliver' as const) }),
  fc.record({ kind: fc.constant('type' as const) }),
  fc.record({ kind: fc.constant('wait' as const), ms: fc.integer({ min: 0, max: 3000 }) }),
  fc.record({
    kind: fc.constant('card' as const),
    status: fc.constantFrom('Working', 'WaitingForInput', 'YourTurn', 'NeedsPermission'),
    questionOpen: fc.boolean()
  }),
  fc.record({
    kind: fc.constant('screen' as const),
    screen: fc.constantFrom('empty' as const, 'draft' as const, 'list' as const, 'dialog' as const)
  })
)

describe('I4: Stop writes one Esc or nothing', () => {
  it('the window is 2 seconds', () => expect(STOP_WINDOW_MS).toBe(2000))

  it('for any order of taps, reads, typing, card and screen changes', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { maxLength: 25 }), async (steps) => {
        let now = 100_000
        let card = { scripted: false, status: 'Working', questionOpen: false }
        let screen: keyof typeof SCREENS = 'empty'
        let last: number | null = null
        const reads: Array<() => void> = []
        const escs: string[] = []
        const wrong: string[] = []
        const stop = createStopTurn({
          card: (id) => (id === T ? card : null),
          readScreen: (_id, cb) => void reads.push(() => cb(SCREENS[screen])),
          lastOperatorWriteAt: () => last,
          input: (_id, data) => {
            // Collected, not thrown: Stop contains a throwing dep, which would hide a failure here.
            if (card.status !== 'Working' || card.questionOpen) wrong.push('card')
            if (screen === 'list' || screen === 'dialog') wrong.push(screen)
            if (last !== null && now - last < 2000) wrong.push('window')
            escs.push(data)
            last = now
            return true
          },
          now: () => now,
          log: () => undefined
        })
        const answers: Array<Promise<{ ok: boolean }>> = []
        for (const s of steps) {
          if (s.kind === 'tap') answers.push(stop.stop(T))
          else if (s.kind === 'deliver') reads.shift()?.()
          else if (s.kind === 'type') last = now
          else if (s.kind === 'wait') now += s.ms
          else if (s.kind === 'card')
            card = { ...card, status: s.status, questionOpen: s.questionOpen }
          else screen = s.screen
          await settle()
        }
        while (reads.length > 0) reads.shift()?.()
        const results = await Promise.all(answers)
        expect(wrong).toEqual([])
        expect(escs.every((d) => d === '\x1b')).toBe(true)
        expect(results.filter((r) => r.ok)).toHaveLength(escs.length)
      }),
      { numRuns: 500 }
    )
  }, 30_000)

  it('a Working card on a still screen is stopped with one Esc', async () => {
    const escs: string[] = []
    const stop = createStopTurn({
      card: () => ({ scripted: false, status: 'Working', questionOpen: false }),
      readScreen: (_id, cb) => cb(SCREENS.draft),
      lastOperatorWriteAt: () => null,
      input: (_id, data) => escs.push(data) > 0,
      now: () => 100_000,
      log: () => undefined
    })
    expect(await stop.stop(T)).toEqual({ ok: true })
    expect(escs).toEqual(['\x1b'])
  })
})
