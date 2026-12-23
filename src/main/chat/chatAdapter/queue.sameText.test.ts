// The queue when one text is in it twice, and when a removed text was never named (spec 2026-12-23
// phone chat composer, "Main"). Beside the locked `../queue.invariant.test.ts`.
import { describe, expect, it } from 'vitest'
import { replayQueue, type QueueEvent } from './queue'

const enq = (text: string | null): QueueEvent => ({ kind: 'enqueue', text })
const deq: QueueEvent = { kind: 'dequeue' }
const leave = (text: string): QueueEvent => ({ kind: 'leave', text })
const shown = (text: string): QueueEvent => ({ kind: 'shown', text })

describe('replayQueue', () => {
  it('a message claude took and then shows leaves an equal one queued', () => {
    expect(replayQueue([enq('go on'), enq('go on'), deq, shown('go on')])).toEqual(['go on'])
    const both = [enq('go on'), enq('go on'), deq, shown('go on'), deq, shown('go on')]
    expect(replayQueue(both)).toEqual([])
  })

  it('a removed text that was already taken is not owed any more', () => {
    const events = [enq('a'), deq, leave('a'), enq('a'), shown('a')]
    expect(replayQueue(events)).toEqual([])
  })

  it('a removed text leaves the queue before it counts as taken', () => {
    expect(replayQueue([enq('a'), deq, enq('a'), leave('a')])).toEqual([])
  })

  it('a message of several lines leaves by its own line', () => {
    const lines = 'go on\nnow'
    expect(replayQueue([enq(lines), shown(lines), enq('b'), deq])).toEqual([])
    const after = [enq('go on'), deq, enq(lines), shown(lines), enq('z'), deq]
    expect(replayQueue(after)).toEqual([])
  })

  it('its own line is found trimmed', () => {
    expect(replayQueue([enq('go on '), enq('go on'), deq, shown('go on')])).toEqual(['go on'])
  })

  it('a removed text that has no entry takes the one with no text, not the oldest', () => {
    expect(replayQueue([enq('a'), enq(null), leave('b')])).toEqual(['a'])
  })
})
