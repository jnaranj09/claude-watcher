// What is drawn after the last item (spec 2026-12-23 "Phone", M3).
import { describe, expect, it } from 'vitest'
import type { PendingMessage, PendingState } from './chatInputStore'
import { chatTail, quietWords, type TailBubble } from './chatTail'

type Input = Parameters<typeof chatTail>[0]

const message = (
  id: number,
  state: PendingState = { kind: 'sent' },
  more: Partial<PendingMessage> = {}
): PendingMessage => ({
  id,
  text: 'fix it',
  working: false,
  after: null,
  state,
  sessionId: 's1',
  seenQueued: false,
  missing: 0,
  ...more
})

const refused: PendingState = { kind: 'refused', code: 'input_has_draft' }
const unknown: PendingState = { kind: 'unknown' }

const tail = (more: Partial<Input>): ReturnType<typeof chatTail> =>
  chatTail({
    pending: [],
    queued: [],
    working: true,
    connected: true,
    needsAnswer: false,
    exited: false,
    quietMs: 0,
    fresh: true,
    ...more
  })
const ids = (bubbles: TailBubble[]): number[] => bubbles.map((b) => b.message.id)
const all = (t: ReturnType<typeof chatTail>): TailBubble[] => [...t.above, ...t.below]

describe('where a bubble sits', () => {
  it('above the dots when sent while idle, below when sent while Working', () => {
    const t = tail({
      pending: [message(1), message(2, { kind: 'sent' }, { working: true })]
    })
    expect([ids(t.above), ids(t.below)]).toEqual([[1], [2]])
  })

  it('below when it is labelled Queued, whatever it was at the tap', () => {
    const t = tail({ pending: [message(1)], queued: ['fix it'] })
    expect(t.below.map((b) => [b.message.id, b.label])).toEqual([[1, 'queued']])
  })

  it('one queued text labels the newer of two pending with it', () => {
    const t = tail({ pending: [message(1), message(2)], queued: ['fix it'] })
    expect(all(t).map((b) => [b.message.id, b.label])).toEqual([
      [1, null],
      [2, 'queued']
    ])
  })
})

describe('what a bubble says and allows', () => {
  it.each<[PendingState, string | null]>([
    [{ kind: 'sending' }, 'sending'],
    [{ kind: 'sent' }, null],
    [refused, 'notSent'],
    [unknown, 'mayHaveArrived']
  ])('%j is labelled %s', (state, label) => {
    expect(all(tail({ pending: [message(1, state)] }))[0]?.label).toBe(label)
  })

  it.each<[string, PendingState, Partial<Input>, boolean]>([
    ['a refused one', refused, {}, true],
    ['an unknown one', unknown, {}, true],
    ['a sent one', { kind: 'sent' }, {}, false],
    ['a sending one', { kind: 'sending' }, {}, false],
    ['an unknown one whose text is queued', unknown, { queued: ['fix it'] }, false],
    ['any after an exit', refused, { exited: true }, false]
  ])('%s is editable: %s', (_what, state, more, editable) => {
    expect(all(tail({ ...more, pending: [message(1, state)] }))[0]?.editable).toBe(editable)
  })

  it('a refused one offers Try again', () => {
    expect(all(tail({ pending: [message(1, refused)] }))[0]?.retryable).toBe(true)
  })

  it.each<[string, Partial<Input>]>([
    ['after an exit', { exited: true }],
    ['while not connected', { connected: false }],
    ['while claude waits', { needsAnswer: true }],
    [
      'while another is sending',
      { pending: [message(1, refused), message(2, { kind: 'sending' })] }
    ]
  ])('no Try again %s', (_when, more) => {
    const t = tail({ pending: [message(1, refused)], ...more })
    expect(all(t).find((b) => b.message.id === 1)?.retryable).toBe(false)
  })
})

describe('the dots', () => {
  it.each<[string, Partial<Input>, ReturnType<typeof chatTail>['dots']]>([
    ['a fresh proof', { quietMs: 9999 }, { state: 'moving', quietFor: null }],
    ['quiet for 10 s', { quietMs: 10_000 }, { state: 'quiet', quietFor: '10s' }],
    ['main cannot tell', { quietMs: null }, { state: 'unknown', quietFor: null }],
    ['a stale frame', { fresh: false, quietMs: 20_000 }, { state: 'unknown', quietFor: null }],
    ['not connected', { connected: false }, null],
    ['not Working', { working: false }, null]
  ])('%s', (_what, more, dots) => {
    expect(tail(more).dots).toEqual(dots)
  })

  it.each([
    [10_000, '10s'],
    [19_999, '10s'],
    [59_999, '50s'],
    [60_000, '1m'],
    [125_000, '2m']
  ])('%i ms reads %s', (ms, words) => {
    expect(quietWords(ms)).toBe(words)
  })
})

it.each([
  ['fix it ', 'fix it'],
  [' fix it', 'fix it'],
  ['fix it', 'fix it ']
])('%j is labelled Queued when claude holds %j, and is not editable', (text, held) => {
  const t = tail({ pending: [message(1, unknown, { text })], queued: [held] })
  expect(all(t).map((b) => [b.label, b.editable])).toEqual([['queued', false]])
})
