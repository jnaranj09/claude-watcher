// Invariants I6 and I7 of the phone Chat composer (spec docs/superpowers/specs/
// 2026-12-23-phone-chat-composer-design.md, "Invariants", "Main" and M2): a redraw of spinner,
// timer, tool blink or claude's waiting notice is never proof; new reply text and a new token count
// are. `chat.activity` carries a terminal id and a number or null, nothing else. The replays are
// real captures of claude (`__fixtures__/activity/2.1/`), one fold a second.
// LOCKED once approved (docs/agent/invariants.lock): a builder never edits this file; changing an
// invariant is the owner's act.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MainFrameSchema } from '../../shared/remote/protocol'
import { createTerminalMirror, type TerminalMirror } from '../pty/terminalMirror'
import type { ScreenRead } from '../send/screenRead'
import { foldSigns, screenSigns, type ScreenSigns, type SignsBase } from './screenSigns'

interface Replay {
  /** The seconds after Enter whose fold said `changed`. */
  changes: number[]
  /** The seconds after Enter with no signs (no input box on the screen). */
  unreadable: number[]
  /** Every row of the screen at the last second, joined. */
  lastScreen: string
}

/** A capture: `[ms since Enter, pty text]` a line. */
function capture(name: string): [number, string][] {
  const file = join(__dirname, '__fixtures__/activity/2.1', `${name}.jsonl`)
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as [number, string])
}

async function readParsed(mirror: TerminalMirror): Promise<ScreenRead> {
  await new Promise<void>((done) => mirror.flush(done))
  const screen = mirror.readScreen()
  if (screen === null) throw new Error('mirror disposed')
  return screen
}

/** Plays a capture up to `seconds` into a mirror of the size it was taken at, folding the screen
 *  once a second, the second of Enter included. */
async function replay(name: string, seconds: number): Promise<Replay> {
  const left = capture(name)
  const mirror = createTerminalMirror(54, 43, 500)
  const out: Replay = { changes: [], unreadable: [], lastScreen: '' }
  let base: SignsBase | null = null
  for (let second = 0; second <= seconds; second++) {
    while (left[0] !== undefined && left[0][0] <= second * 1000) {
      mirror.write(left.shift()?.[1] ?? '')
    }
    const screen = await readParsed(mirror)
    out.lastScreen = screen.rows.map((r) => r.map((c) => c.ch).join('')).join('\n')
    const signs = screenSigns(screen)
    if (signs === null) {
      out.unreadable.push(second)
      base = null
      continue
    }
    const folded = foldSigns(base, signs)
    base = folded.base
    if (folded.changed) out.changes.push(second)
  }
  mirror.dispose()
  return out
}

/** The longest stretch with no change between second `from` and second `to`. */
function longestGap(changes: readonly number[], from: number, to: number): number {
  const marks = [from, ...changes.filter((s) => s > from && s < to), to]
  return Math.max(...marks.slice(1).map((s, i) => s - (marks[i] ?? from)))
}

describe('I6: a stalled or silent turn gives no proof', () => {
  // `from`: the last second a change may come. Every second is readable, so "no change" is not an
  // empty answer; claude kept drawing (spinner, timer, blink, notice) the whole time.
  it.each<[string, number, string]>([
    ['stall-mid', 9, 'Waiting for API response'],
    ['stall-start', 5, '… (59s)'],
    ['tool', 4, 'sleep 60']
  ])('%s: no change after second %i', async (name, from, drawn) => {
    const r = await replay(name, 60)
    expect(r.unreadable).toEqual([])
    expect(r.lastScreen).toContain(drawn)
    expect(r.changes.filter((s) => s > from)).toEqual([])
  })

  it.each(['stall-mid', 'tool'])(
    '%s: the turn did give proof before it went silent',
    async (name) => {
      expect((await replay(name, 9)).changes.length).toBeGreaterThan(0)
    }
  )
})

describe('I6: a turn that produces gives proof', () => {
  it.each<[string, number]>([
    ['stream', 29],
    ['think', 30]
  ])('%s: no gap over 3 s up to second %i', async (name, to) => {
    const r = await replay(name, to)
    expect(r.unreadable).toEqual([])
    expect(longestGap(r.changes, 0, to)).toBeLessThanOrEqual(3)
  })
})

describe('I6: what counts as a change', () => {
  const signs = (rows: string[], tokens: string | null): ScreenSigns => ({ rows, tokens })
  const changedIn = (steps: readonly ScreenSigns[]): boolean[] => {
    let base: SignsBase | null = null
    return steps.map((step) => {
      const folded = foldSigns(base, step)
      base = folded.base
      return folded.changed
    })
  }

  it('the first screen is a baseline, not a change', () => {
    expect(changedIn([signs(['a'], '500')])).toEqual([false])
  })

  it('a token count that goes away and comes back the same is no change', () => {
    const steps = [signs(['a'], '500'), signs(['a'], null), signs(['a'], '500')]
    expect(changedIn(steps)).toEqual([false, false, false])
  })

  it('a new token count is a change, also after a second with none', () => {
    const steps = [
      signs(['a'], '500'),
      signs(['a'], '501'),
      signs(['a'], null),
      signs(['a'], '502')
    ]
    expect(changedIn(steps)).toEqual([false, true, false, true])
  })

  it('new or changed rows are a change', () => {
    const steps = [signs(['a'], null), signs(['a', 'b'], null), signs(['a', 'c'], null)]
    expect(changedIn(steps)).toEqual([false, true, true])
  })
})

describe('I7: chat.activity carries a terminal id and a number or null', () => {
  const frame = { type: 'chat.activity', terminalId: 't1', quietMs: 0 }
  const accepts = (value: unknown): boolean => MainFrameSchema.safeParse(value).success

  it.each<[string, number | null]>([
    ['zero', 0],
    ['a number', 12_000],
    ['null', null]
  ])('accepts quietMs %s', (_name, quietMs) => {
    expect(accepts({ ...frame, quietMs })).toBe(true)
  })

  it.each<[string, Record<string, unknown>]>([
    ['a screen row', { rows: ['secret'] }],
    ['a token count', { tokens: '500' }],
    ['a text', { text: 'secret' }],
    ['any other key', { extra: 1 }],
    ['a negative quietMs', { quietMs: -1 }],
    ['a fractional quietMs', { quietMs: 1.5 }],
    ['a quietMs that is a string', { quietMs: '0' }],
    ['no quietMs', { quietMs: undefined }]
  ])('refuses %s', (_name, over) => {
    expect(accepts(frame)).toBe(true)
    expect(accepts({ ...frame, ...over })).toBe(false)
  })
})
