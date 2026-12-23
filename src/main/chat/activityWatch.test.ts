// Machine M2 (spec 2026-12-23 phone chat composer): one test a row, on a fake clock and a fake
// screen read.
import { describe, expect, it, vi } from 'vitest'
import { CHAT_ACTIVITY_STALE_MS } from '../../shared/remote/chat'
import type { ScreenRead } from '../send/screenRead'
import { createActivityWatch, type ActivityWatch } from './activityWatch'

const RULE = '─'.repeat(20)
const blank = { ch: ' ', dim: false }

function screen(text: string, o: { cols?: number; box?: boolean } = {}): ScreenRead {
  const cols = o.cols ?? 20
  const box = (o.box ?? true) ? [RULE, '❯', RULE] : ['menu']
  const rows = [text, ...box].map((line) =>
    [...line.padEnd(20, line === RULE ? '─' : ' ')].map((ch) => ({ ch, dim: false }))
  )
  if (cols !== 20)
    for (const row of rows) row.push({ ch: row[0]?.ch === '─' ? '─' : ' ', dim: false })
  return { rows, cursorRow: 2, cursorCol: 2, cursorHidden: false, cols }
}

interface Rig {
  watch: ActivityWatch
  sent: [string, number | null][]
  reads: () => number
  cleared: () => number
  set: (over: { screen?: ScreenRead | null; working?: boolean; hold?: boolean }) => void
  /** Run `n` seconds, one tick each. */
  run: (n?: number) => void
  /** Answer every held read. */
  release: () => void
}

function rig(working = true): Rig {
  let now = 0
  let shown: ScreenRead | null = screen('a')
  let isWorking = working
  let hold = false
  let reads = 0
  let cleared = 0
  const held: (() => void)[] = []
  const ticks = new Set<() => void>()
  const sent: [string, number | null][] = []
  const watch = createActivityWatch(
    {
      readScreen: (_t, cb) => {
        reads += 1
        const at = shown
        if (hold) held.push(() => cb(at))
        else cb(at)
      },
      isWorking: () => isWorking,
      timers: {
        now: () => now,
        setInterval: (cb, ms) => {
          expect(ms).toBe(1000)
          // A frame a tick: the phone must not call the last one stale before the next.
          expect(ms * 2).toBeLessThan(CHAT_ACTIVITY_STALE_MS)
          ticks.add(cb)
          return cb
        },
        clearInterval: (h) => {
          cleared += 1
          ticks.delete(h as () => void)
        }
      }
    },
    (t, q) => void sent.push([t, q])
  )
  return {
    watch,
    sent,
    reads: () => reads,
    cleared: () => cleared,
    set: (over) => {
      if (over.screen !== undefined) shown = over.screen
      if (over.working !== undefined) isWorking = over.working
      if (over.hold !== undefined) hold = over.hold
    },
    run: (n = 1) => {
      for (let i = 0; i < n; i++) {
        now += 1000
        for (const tick of [...ticks]) tick()
      }
    },
    release: () => {
      for (const answer of held.splice(0)) answer()
    }
  }
}

const quiet = (r: Rig): (number | null)[] => r.sent.map(([, q]) => q)

/** A watched, already Working terminal. */
function started(working = true): Rig {
  const r = rig(working)
  r.watch.start('t1')
  return r
}

describe('createActivityWatch (M2)', () => {
  it('a turn that starts while watched counts as proof', () => {
    const r = started(false)
    r.run()
    r.set({ working: true })
    r.run(2)
    expect(r.sent).toEqual([
      ['t1', 0],
      ['t1', 1000]
    ])
  })

  it('already Working at the first tick: nothing is known until a change', () => {
    const r = started()
    r.run(2)
    r.set({ screen: screen('b') })
    r.run(2)
    expect(quiet(r)).toEqual([null, null, 0, 1000])
  })

  it('no change and no proof for 10 s: the time since watching began', () => {
    const r = started()
    r.run(12)
    expect(quiet(r).slice(9)).toEqual([null, 10_000, 11_000])
  })

  it('a change gives 0 again', () => {
    const r = started()
    r.run(12)
    r.set({ screen: screen('b') })
    r.run()
    expect(quiet(r).at(-1)).toBe(0)
  })

  it.each<[string, ScreenRead | null]>([
    ['no input box', screen('a', { box: false })],
    ['no screen', null]
  ])('%s: cannot tell, and proof and start are forgotten', (_name, lost) => {
    const r = started()
    r.run()
    r.set({ screen: screen('b') })
    r.run()
    r.set({ screen: lost })
    r.run()
    r.set({ screen: screen('c') })
    r.run(11)
    const after = quiet(r).slice(2)
    expect(after[0]).toBeNull()
    expect(after.slice(1, 11)).toEqual(Array.from({ length: 10 }, () => null))
    expect(after[11]).toBe(10_000)
  })

  it('after a size change no change counts for 2 s', () => {
    const r = started()
    r.run()
    r.set({ screen: screen('b', { cols: 21 }) })
    r.run()
    r.set({ screen: screen('c', { cols: 21 }) })
    r.run()
    r.set({ screen: screen('d', { cols: 21 }) })
    r.run()
    expect(quiet(r)).toEqual([null, null, null, 0])
  })

  it('one more row is a size change too (the phone keyboard)', () => {
    const taller = (text: string): ScreenRead => {
      const read = screen(text)
      return { ...read, rows: [...read.rows, read.rows.at(-1)?.map(() => blank) ?? []] }
    }
    const r = started()
    r.run()
    r.set({ screen: taller('b') })
    r.run()
    r.set({ screen: taller('c') })
    r.run()
    expect(quiet(r)).toEqual([null, null, null])
  })

  it('the turn start one terminal was waiting for is not proof for the next', () => {
    const r = rig(false)
    r.watch.start('t1')
    r.run()
    r.watch.start('t2')
    r.set({ working: true })
    r.run()
    expect(quiet(r)).toEqual([null])
  })

  it('a tick while a read runs is skipped', () => {
    const r = started()
    r.set({ hold: true })
    r.run(3)
    expect(r.reads()).toBe(1)
    r.release()
    r.run()
    expect(r.reads()).toBe(2)
  })

  it.each<[string, (r: Rig) => void]>([
    ['stop', (r) => r.watch.stop()],
    ['a new start', (r) => r.watch.start('t2')]
  ])('a read that answers after %s sends nothing', (_name, end) => {
    const r = started()
    r.set({ hold: true })
    r.run()
    end(r)
    r.release()
    expect(r.sent).toEqual([])
  })

  it('a read that answers after the card left Working sends nothing', () => {
    const r = started()
    r.set({ hold: true })
    r.run()
    r.set({ working: false })
    r.release()
    expect(r.sent).toEqual([])
  })

  it('not Working reads nothing and sends nothing, and a read in flight does not stick', () => {
    const r = started()
    r.set({ hold: true })
    r.run()
    r.set({ working: false, hold: false })
    r.run(3)
    expect([r.reads(), r.sent]).toEqual([1, []])
    r.set({ working: true })
    r.run()
    expect(quiet(r)).toEqual([0])
  })

  it('stop clears the timer', () => {
    const r = started()
    r.run()
    r.watch.stop()
    r.run(3)
    expect([r.cleared(), r.reads()]).toEqual([1, 1])
  })

  it('a read that throws is logged by code, and the next tick reads again', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let calls = 0
    let tick = (): void => undefined
    const watch = createActivityWatch(
      {
        readScreen: () => {
          calls += 1
          throw new Error('secret')
        },
        isWorking: () => true,
        timers: {
          now: () => 0,
          setInterval: (cb) => {
            tick = cb
            return 1
          },
          clearInterval: () => undefined
        }
      },
      () => undefined
    )
    watch.start('t1')
    tick()
    tick()
    expect(calls).toBe(2)
    expect(warn.mock.calls).toEqual([
      ['[claude-watcher][chat] code=activity_read_failed'],
      ['[claude-watcher][chat] code=activity_read_failed']
    ])
    warn.mockRestore()
  })
})
