// Invariant I4 of the phone's Chat (spec docs/superpowers/specs/2026-12-23-phone-chat-composer-design.md
// "Invariants", M3): `Queued` shows only for a text the page's `queued` holds, and always below the
// dots. With it: every pending message is drawn once, and the dots move only with a fresh proof.
// LOCKED once approved (docs/agent/invariants.lock): a builder never edits this file; changing an
// invariant is the owner's act.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { PendingMessage, PendingState } from './chatInputStore'
import { chatTail, type ChatTail } from './chatTail'

type Input = Parameters<typeof chatTail>[0]

const textArb = fc.constantFrom('continue', 'fix it', 'run it')
const stateArb: fc.Arbitrary<PendingState> = fc.oneof(
  fc.constant<PendingState>({ kind: 'sending' }),
  fc.constant<PendingState>({ kind: 'sent' }),
  fc.constant<PendingState>({ kind: 'unknown' }),
  fc
    .constantFrom('input_has_draft' as const, 'send_left_in_box' as const)
    .map((code): PendingState => ({ kind: 'refused', code }))
)
const messageArb = fc.record({
  text: textArb,
  working: fc.boolean(),
  after: fc.constantFrom<string | null | undefined>('p1', null, undefined),
  state: stateArb,
  sessionId: fc.constantFrom<string | null>('s1', null),
  seenQueued: fc.boolean(),
  missing: fc.nat(1)
})
/** The card as the screen reads it: its status decides `working`, `needsAnswer` and `exited`. */
const cardArb = fc.constantFrom('working', 'working', 'idle', 'needs', 'exited')
const inputArb: fc.Arbitrary<Input> = fc
  .record({
    pending: fc.array(messageArb, { maxLength: 6 }),
    queued: fc.array(fc.oneof(textArb, fc.constant('typed on the desktop')), { maxLength: 4 }),
    card: cardArb,
    connected: fc.boolean(),
    quietMs: fc.oneof(fc.constant(null), fc.constantFrom(0, 9999, 10_000), fc.nat(200_000)),
    fresh: fc.boolean()
  })
  .map(({ pending, card, ...rest }) => ({
    ...rest,
    pending: pending.map((m, i): PendingMessage => ({ id: i + 1, ...m })),
    working: card === 'working',
    needsAnswer: card === 'needs',
    exited: card === 'exited'
  }))

const bubbles = (tail: ChatTail): ChatTail['above'] => [...tail.above, ...tail.below]
const queuedBubbles = (tail: ChatTail): ChatTail['above'] =>
  bubbles(tail).filter((b) => b.label === 'queued')
const count = (texts: readonly string[], text: string): number =>
  texts.filter((t) => t === text).length

function expectQueuedOnlyFromThePage(input: Input): void {
  const labelled = queuedBubbles(chatTail(input))
  const texts = labelled.map((b) => b.message.text)
  for (const text of texts) {
    expect(count(texts, text)).toBeLessThanOrEqual(count(input.queued, text))
  }
  for (const bubble of labelled) {
    expect(['sent', 'unknown']).toContain(bubble.message.state.kind)
  }
}

function expectQueuedBelowTheDots(input: Input): void {
  const tail = chatTail(input)
  expect(tail.above.filter((b) => b.label === 'queued')).toEqual([])
  const drawn = bubbles(tail).map((b) => b.message.id)
  expect(drawn.sort((a, b) => a - b)).toEqual(input.pending.map((m) => m.id))
}

function expectDotsOnlyWithProof(input: Input): void {
  const { dots } = chatTail(input)
  expect(dots !== null).toBe(input.connected && input.working)
  const proof = input.fresh && input.quietMs !== null && input.quietMs < 10_000
  expect(dots?.state === 'moving' && !proof).toBe(false)
}

const sent = (id: number, text: string): PendingMessage => ({
  id,
  text,
  working: false,
  after: null,
  state: { kind: 'sent' },
  sessionId: 's1',
  seenQueued: false,
  missing: 0
})
const live: Input = {
  pending: [],
  queued: [],
  working: true,
  connected: true,
  needsAnswer: false,
  exited: false,
  quietMs: 0,
  fresh: true
}

describe('I4: the tail of the conversation', () => {
  it('says Queued only for a text in the page queue, once for each time it is there', () => {
    fc.assert(fc.property(inputArb, expectQueuedOnlyFromThePage), { numRuns: 1000 })
  })

  it('draws every message once, and a Queued one below the dots', () => {
    fc.assert(fc.property(inputArb, expectQueuedBelowTheDots), { numRuns: 1000 })
  })

  it('has dots only while connected and Working, and moves them only with a fresh proof', () => {
    fc.assert(fc.property(inputArb, expectDotsOnlyWithProof), { numRuns: 1000 })
  })

  it('does say Queued, below the dots, for a sent text the page queue holds', () => {
    const tail = chatTail({ ...live, pending: [sent(1, 'fix it')], queued: ['fix it'] })
    expect(tail.below.map((b) => [b.message.id, b.label])).toEqual([[1, 'queued']])
    expect(tail.dots?.state).toBe('moving')
  })
})
