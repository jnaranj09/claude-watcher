// Invariant I9 of the phone Chat view (spec 2026-12-16 "Invariants", machine M5; D16, D47): the
// keyed coalescer. A burst on one key sends at once and once at the window's end; a lone note sends
// one; two keys inside one window each send at once (key B's note does not mark key A); nothing
// after `dispose`. Fake timers.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createKeyedCoalescer } from './coalescer'

const WINDOW = 250

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function rig(): { sent: string[]; c: ReturnType<typeof createKeyedCoalescer> } {
  const sent: string[] = []
  return { sent, c: createKeyedCoalescer(WINDOW, (key: string) => void sent.push(key)) }
}

describe('I9: the keyed coalescer (M5)', () => {
  it('a lone note sends at once, and nothing more', () => {
    const { sent, c } = rig()
    c.note('a')
    expect(sent).toEqual(['a'])
    vi.advanceTimersByTime(WINDOW * 4)
    expect(sent).toEqual(['a'])
  })

  it('a burst on one key sends at once and once at the end of the window', () => {
    const { sent, c } = rig()
    c.note('a')
    vi.advanceTimersByTime(50)
    c.note('a')
    vi.advanceTimersByTime(50)
    c.note('a')
    expect(sent).toEqual(['a'])
    vi.advanceTimersByTime(WINDOW - 101)
    expect(sent).toEqual(['a'])
    vi.advanceTimersByTime(1)
    expect(sent).toEqual(['a', 'a'])
    vi.advanceTimersByTime(WINDOW * 4)
    expect(sent).toEqual(['a', 'a'])
  })

  it('a note after a quiet window closed sends at once', () => {
    const { sent, c } = rig()
    c.note('a')
    vi.advanceTimersByTime(WINDOW + 50)
    c.note('a')
    expect(sent).toEqual(['a', 'a'])
  })

  it("two keys inside one window each send at once; key B's note does not mark key A", () => {
    const { sent, c } = rig()
    c.note('a')
    vi.advanceTimersByTime(10)
    c.note('b')
    expect(sent).toEqual(['a', 'b'])
    vi.advanceTimersByTime(WINDOW * 4)
    expect(sent).toEqual(['a', 'b'])
  })

  it('a marked key sends its trailing frame while another key stays quiet', () => {
    const { sent, c } = rig()
    c.note('a')
    c.note('b')
    vi.advanceTimersByTime(100)
    c.note('a')
    vi.advanceTimersByTime(WINDOW)
    expect(sent).toEqual(['a', 'b', 'a'])
  })

  it('dispose clears every timer and nothing is sent after it, a marked window included', () => {
    const { sent, c } = rig()
    c.note('a')
    c.note('b')
    c.note('a')
    c.dispose()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(WINDOW * 4)
    c.note('a')
    expect(sent).toEqual(['a', 'b'])
  })
})
