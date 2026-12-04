// LOCKED invariant tests (I2, phone-motion design D2 "Pull" table). Implementation-independent:
// they feed events to `pull` and read back `{ state, effects }`. Do not change without the owner.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { motion } from '../ui/tokens'
import { PULL_IDLE, pull, type PullEffect, type PullEvent, type PullState } from './pullModel'

const idle: PullState = { kind: 'idle' }
const pulling: PullState = { kind: 'pulling' }
const armed: PullState = { kind: 'armed' }
const refreshing: PullState = { kind: 'refreshing' }
const failed: PullState = { kind: 'failed' }

const below = motion.pullArm - 1
const above = motion.pullArm + 8
const dragDown: PullEvent = { type: 'drag', distance: 10, atTop: true }
const dragArm = (distance: number): PullEvent => ({ type: 'drag', distance, atTop: true })
const release: PullEvent = { type: 'release' }
const done: PullEvent = { type: 'done' }
const failedEv: PullEvent = { type: 'failed' }
const tryAgain: PullEvent = { type: 'tryAgain' }
const snapshot: PullEvent = { type: 'snapshot' }
const disconnect: PullEvent = { type: 'disconnect' }

function check(from: PullState, event: PullEvent, to: PullState, effects: PullEffect[]): void {
  expect(pull(from, event)).toEqual({ state: to, effects })
}

describe('pull: every row of the spec table', () => {
  it('Idle + drag down at top -> Pulling, no effects', () => {
    check(idle, dragDown, pulling, [])
  })
  it('Pulling + distance >= pullArm -> Armed, tick', () => {
    check(pulling, dragArm(motion.pullArm), armed, ['tick'])
    check(pulling, dragArm(above), armed, ['tick'])
  })
  it('Armed + distance < pullArm -> Pulling, no effects (no tick until armed again)', () => {
    check(armed, dragArm(below), pulling, [])
    check(armed, dragArm(0), pulling, [])
  })
  it('Pulling + release -> Idle, no effects', () => {
    check(pulling, release, idle, [])
  })
  it('Armed + release -> Refreshing, resync', () => {
    check(armed, release, refreshing, ['resync'])
  })
  it('Refreshing + resync done -> Idle, no effects', () => {
    check(refreshing, done, idle, [])
  })
  it('Refreshing + resync failed -> Failed, showBanner', () => {
    check(refreshing, failedEv, failed, ['showBanner'])
  })
  it('Failed + drag down at top -> Pulling, clearBanner', () => {
    check(failed, dragDown, pulling, ['clearBanner'])
  })
  it('Failed + try again -> Refreshing, clearBanner then resync', () => {
    check(failed, tryAgain, refreshing, ['clearBanner', 'resync'])
  })
  it('Failed + snapshot -> Idle, clearBanner', () => {
    check(failed, snapshot, idle, ['clearBanner'])
  })
  it.each([
    ['Pulling', pulling],
    ['Armed', armed],
    ['Refreshing', refreshing],
    ['Failed', failed]
  ])('%s + disconnect -> Idle, clearBanner', (_name, from) => {
    check(from, disconnect, idle, ['clearBanner'])
  })
  it.each([
    ['Idle', idle],
    ['Pulling', pulling],
    ['Armed', armed]
  ])('%s + resync done / failed (stale result) -> same, no effects', (_name, from) => {
    check(from, done, from, [])
    check(from, failedEv, from, [])
  })
  it('Failed + resync done / failed -> Failed, no effects', () => {
    check(failed, done, failed, [])
    check(failed, failedEv, failed, [])
  })
  it('Refreshing + drag / release / distance / try again -> Refreshing, no second resync', () => {
    for (const ev of [dragDown, dragArm(0), dragArm(above), release, tryAgain]) {
      check(refreshing, ev, refreshing, [])
    }
  })
  it.each([
    ['Idle', idle],
    ['Pulling', pulling],
    ['Armed', armed],
    ['Refreshing', refreshing]
  ])('%s + snapshot -> same, no effects', (_name, from) => {
    check(from, snapshot, from, [])
  })
  it('Idle + try again -> Idle and Refreshing + try again -> Refreshing, no effects', () => {
    check(idle, tryAgain, idle, [])
    check(refreshing, tryAgain, refreshing, [])
  })
})

describe('pull: drag edges', () => {
  it('Idle + first drag already at or past pullArm -> Pulling, no tick (arming is the next drag)', () => {
    check(idle, dragArm(motion.pullArm), pulling, [])
    check(idle, dragArm(above), pulling, [])
  })
  it('Failed + first drag already at or past pullArm -> Pulling, clearBanner only', () => {
    check(failed, dragArm(motion.pullArm), pulling, ['clearBanner'])
    check(failed, dragArm(above), pulling, ['clearBanner'])
  })
  it('Pulling/Armed: distance decides, atTop is ignored', () => {
    const away = (distance: number): PullEvent => ({ type: 'drag', distance, atTop: false })
    check(pulling, away(above), armed, ['tick'])
    check(pulling, away(below), pulling, [])
    check(armed, away(below), pulling, [])
    check(armed, away(above), armed, [])
  })
  it('Idle + drag not at top, or distance 0 -> Idle, no effects', () => {
    check(idle, { type: 'drag', distance: 10, atTop: false }, idle, [])
    check(idle, { type: 'drag', distance: 0, atTop: true }, idle, [])
    check(idle, { type: 'drag', distance: 0, atTop: false }, idle, [])
  })
  it('Failed + drag not at top, or distance 0 -> Failed, no effects (banner stays)', () => {
    check(failed, { type: 'drag', distance: 10, atTop: false }, failed, [])
    check(failed, { type: 'drag', distance: 0, atTop: true }, failed, [])
  })
  it('Pulling + distance < pullArm -> Pulling, no effects', () => {
    check(pulling, dragArm(below), pulling, [])
  })
  it('Armed + distance >= pullArm -> Armed, no second tick', () => {
    check(armed, dragArm(motion.pullArm), armed, [])
    check(armed, dragArm(above), armed, [])
  })
})

/** The table as a function, for the exhaustive "any other pair" check.
 *  Arming happens on the next drag: a first drag from Idle/Failed is Pulling even past pullArm. */
function expected(state: PullState, event: PullEvent): { state: PullState; effects: PullEffect[] } {
  const same = { state, effects: [] as PullEffect[] }
  const to = (s: PullState, effects: PullEffect[] = []) => ({ state: s, effects })
  switch (state.kind) {
    case 'idle':
      if (event.type === 'drag' && event.atTop && event.distance > 0) return to(pulling)
      return same
    case 'pulling':
      if (event.type === 'drag' && event.distance >= motion.pullArm) return to(armed, ['tick'])
      if (event.type === 'release') return to(idle)
      if (event.type === 'disconnect') return to(idle, ['clearBanner'])
      return same
    case 'armed':
      if (event.type === 'drag' && event.distance < motion.pullArm) return to(pulling)
      if (event.type === 'release') return to(refreshing, ['resync'])
      if (event.type === 'disconnect') return to(idle, ['clearBanner'])
      return same
    case 'refreshing':
      if (event.type === 'done') return to(idle)
      if (event.type === 'failed') return to(failed, ['showBanner'])
      if (event.type === 'disconnect') return to(idle, ['clearBanner'])
      return same
    case 'failed':
      if (event.type === 'drag' && event.atTop && event.distance > 0)
        return to(pulling, ['clearBanner'])
      if (event.type === 'tryAgain') return to(refreshing, ['clearBanner', 'resync'])
      if (event.type === 'snapshot') return to(idle, ['clearBanner'])
      if (event.type === 'disconnect') return to(idle, ['clearBanner'])
      return same
  }
}

const ALL_STATES: PullState[] = [idle, pulling, armed, refreshing, failed]
const dragsFor = (state: PullState): PullEvent[] =>
  state.kind === 'idle' || state.kind === 'failed'
    ? [
        { type: 'drag', distance: 10, atTop: true },
        { type: 'drag', distance: motion.pullArm, atTop: true },
        { type: 'drag', distance: above, atTop: true },
        { type: 'drag', distance: 10, atTop: false },
        { type: 'drag', distance: above, atTop: false },
        { type: 'drag', distance: 0, atTop: true }
      ]
    : [
        { type: 'drag', distance: 0, atTop: true },
        { type: 'drag', distance: below, atTop: true },
        { type: 'drag', distance: motion.pullArm, atTop: true },
        { type: 'drag', distance: above, atTop: true },
        { type: 'drag', distance: below, atTop: false },
        { type: 'drag', distance: motion.pullArm, atTop: false },
        { type: 'drag', distance: above, atTop: false }
      ]
const NON_DRAG: PullEvent[] = [release, done, failedEv, tryAgain, snapshot, disconnect]

describe('pull: every (state, event) pair is defined', () => {
  it('all 5 states x all 7 event types give exactly the table result', () => {
    for (const from of ALL_STATES) {
      for (const event of [...dragsFor(from), ...NON_DRAG]) {
        expect(pull(from, event), `${from.kind} + ${JSON.stringify(event)}`).toEqual(
          expected(from, event)
        )
      }
    }
  })
  it('every pair returns a PullState and an effects array, and does not mutate its input', () => {
    for (const from of ALL_STATES) {
      const copy = JSON.stringify(from)
      for (const event of [...dragsFor(from), ...NON_DRAG]) {
        const out = pull(from, event)
        expect(['idle', 'pulling', 'armed', 'refreshing', 'failed']).toContain(out.state.kind)
        expect(Array.isArray(out.effects)).toBe(true)
        expect(JSON.stringify(from)).toBe(copy)
      }
    }
  })
  it('PULL_IDLE is the Idle state', () => {
    expect(PULL_IDLE).toEqual(idle)
  })
})

const eventArb: fc.Arbitrary<PullEvent> = fc.oneof(
  fc.record({
    type: fc.constant('drag' as const),
    distance: fc.oneof(
      fc.integer({ min: 0, max: 200 }),
      fc.constantFrom(0, motion.pullArm - 1, motion.pullArm, motion.pullArm + 1)
    ),
    atTop: fc.boolean()
  }),
  fc.constantFrom<PullEvent>(release, done, failedEv, tryAgain, snapshot, disconnect)
)

describe('pull: I2 over random event sequences from PULL_IDLE', () => {
  it('a tick only on entering Armed (never two without leaving Armed); a resync only from Armed + release or Failed + try again; never two resyncs without done / failed / disconnect between', () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 80 }), (events) => {
        let state = PULL_IDLE
        let ticksSinceLeavingArmed = 0
        let resyncPending = false
        for (const event of events) {
          const prev = state
          const out = pull(prev, event)
          const ticks = out.effects.filter((e) => e === 'tick').length
          const resyncs = out.effects.filter((e) => e === 'resync').length

          // tick: at most one, and exactly when the machine enters Armed
          expect(ticks).toBeLessThanOrEqual(1)
          expect(ticks === 1).toBe(out.state.kind === 'armed' && prev.kind !== 'armed')
          if (prev.kind !== 'armed') ticksSinceLeavingArmed = 0
          ticksSinceLeavingArmed += ticks
          expect(ticksSinceLeavingArmed).toBeLessThanOrEqual(1)

          // resync: at most one, only from the two sources, and not while one is pending
          expect(resyncs).toBeLessThanOrEqual(1)
          if (resyncs === 1) {
            const fromArmedRelease = prev.kind === 'armed' && event.type === 'release'
            const fromFailedTryAgain = prev.kind === 'failed' && event.type === 'tryAgain'
            expect(fromArmedRelease || fromFailedTryAgain).toBe(true)
            expect(out.state.kind).toBe('refreshing')
            expect(resyncPending).toBe(false)
            resyncPending = true
          }
          if (event.type === 'done' || event.type === 'failed' || event.type === 'disconnect') {
            resyncPending = false
          }

          // the banner effects match the Failed state
          if (out.effects.includes('showBanner')) expect(out.state.kind).toBe('failed')
          state = out.state
        }
      }),
      { numRuns: 500 }
    )
  })

  it('is deterministic: the same state and event give the same result', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ALL_STATES), eventArb, (s, e) => {
        expect(pull(s, e)).toEqual(pull(s, e))
      })
    )
  })

  it('Refreshing is left only by done, failed or disconnect', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const out = pull(refreshing, e)
        if (e.type === 'done' || e.type === 'failed' || e.type === 'disconnect') {
          expect(out.state.kind).not.toBe('refreshing')
        } else {
          expect(out).toEqual({ state: refreshing, effects: [] })
        }
      })
    )
  })
})
