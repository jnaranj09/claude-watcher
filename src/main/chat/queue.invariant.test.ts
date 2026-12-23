// Invariant I5 of the phone Chat composer (spec docs/superpowers/specs/
// 2026-12-23-phone-chat-composer-design.md, "Invariants" and "Main"): `queued` never holds a
// message whose own line shows, also with `enqueue` lines that have no text; at most 20; no claude
// tag text and no other process's text leaves main. The table rows are sanitized real sequences.
// LOCKED once approved (docs/agent/invariants.lock): a builder never edits this file; changing an
// invariant is the owner's act.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  CHAT_QUEUED_MAX
} from '../../shared/remote/chat'
import { SendTextSchema } from '../../shared/schemas/send'
import { TranscriptEntrySchema } from '../../shared/schemas/transcriptEntry'
import { buildPage, createLexCache } from './chatAdapter'
import { queueEvent, replayQueue, type QueueEvent } from './chatAdapter/queue'
import { queuedCommand, queueOperation } from './test/queueLines'
import {
  assistantText,
  linesBackward,
  transcriptOf,
  user,
  userBlocks,
  type Built
} from './test/transcriptBuilder'

const enq = (text: string | null): QueueEvent => ({ kind: 'enqueue', text })
const deq: QueueEvent = { kind: 'dequeue' }
const leave = (text: string): QueueEvent => ({ kind: 'leave', text })
const shown = (text: string): QueueEvent => ({ kind: 'shown', text })

const NOTIFICATION = '<task-notification><task-id>x</task-id></task-notification>'

const eventOf = (line: Built): QueueEvent | null =>
  queueEvent(TranscriptEntrySchema.parse(JSON.parse(line.line)))

const replayLines = (lines: readonly Built[]): string[] =>
  replayQueue(
    lines.flatMap((l) => {
      const event = eventOf(l)
      return event === null ? [] : [event]
    })
  )

describe('I5: queueEvent reads the lines claude writes', () => {
  const at = { parentUuid: null }
  it.each<[string, Built, QueueEvent]>([
    ['enqueue with its text', queueOperation('enqueue', 'fix it'), enq('fix it')],
    ['enqueue with no text', queueOperation('enqueue'), enq(null)],
    ['dequeue', queueOperation('dequeue'), deq],
    ['remove', queueOperation('remove', 'fix it'), leave('fix it')],
    ['popAll', queueOperation('popAll', 'fix it'), leave('fix it')],
    ['a user line', user('fix it', at), shown('fix it')],
    ['a human queued_command', queuedCommand('fix it', at), shown('fix it')]
  ])('%s', (_name, line, event) => {
    expect(eventOf(line)).toEqual(event)
  })

  it.each<[string, Built]>([
    ['an answer', assistantText('fix it', at)],
    ['a tool result', userBlocks([{ type: 'tool_result', content: 'fix it' }], at)],
    [
      'a peer queued_command',
      queuedCommand('fix it', at, { attachment: { origin: { kind: 'peer' } } })
    ],
    [
      'a task notification queued_command',
      queuedCommand(NOTIFICATION, at, {
        attachment: { commandMode: 'task-notification', origin: { kind: 'task-notification' } }
      })
    ]
  ])('%s is no queue event', (_name, line) => {
    expect(eventOf(line)).toBeNull()
  })
})

describe('I5: the queue after real sequences', () => {
  // `held` is the queue after the first `at` events: it proves the row put something in the queue
  // before the rest takes it out.
  it.each<[string, QueueEvent[], number, string[], string[]]>([
    [
      'an enqueue with no text leaves by the remove that names it, the next one by dequeue',
      [enq(null), leave('a'), enq('b'), deq],
      3,
      ['b'],
      []
    ],
    ['dequeue drops the oldest', [enq('a'), enq('b'), deq], 2, ['a', 'b'], ['b']],
    ['remove drops its text', [enq('a'), leave('a')], 1, ['a'], []],
    [
      'remove drops its own text, not the oldest',
      [enq('a'), enq('b'), leave('b')],
      2,
      ['a', 'b'],
      ['a']
    ],
    [
      'popAll of each text empties it',
      [enq('a'), enq('b'), leave('a'), leave('b')],
      2,
      ['a', 'b'],
      []
    ],
    [
      'a shown line drops one of two equal texts',
      [enq('a'), enq('a'), shown('a')],
      2,
      ['a', 'a'],
      ['a']
    ],
    [
      'two dequeues take the entry with no text and the one with a',
      [enq(null), enq('a'), deq, deq, shown('a')],
      2,
      ['a'],
      []
    ],
    ['a shown line with no dequeue still takes its text out', [enq('a'), shown('a')], 1, ['a'], []],
    [
      'a task notification never comes out',
      [enq('a'), enq(NOTIFICATION), enq('b')],
      3,
      ['a', 'b'],
      ['a', 'b']
    ],
    [
      'a task notification first takes the first dequeue',
      [enq(NOTIFICATION), enq('a'), deq],
      2,
      ['a'],
      ['a']
    ],
    [
      'a task notification in the middle takes its own dequeue',
      [enq('a'), enq(NOTIFICATION), enq('b'), deq, deq],
      3,
      ['a', 'b'],
      ['b']
    ]
  ])('%s', (_name, events, at, held, wanted) => {
    expect(replayQueue(events.slice(0, at))).toEqual(held)
    expect(replayQueue(events)).toEqual(wanted)
  })

  it.each([
    ['<task-notification>x</task-notification>'],
    ['<command-message>x</command-message>'],
    ['<local-command-stdout>x</local-command-stdout>'],
    ['<local-command-stderr>x</local-command-stderr>'],
    ['<bash-stdout>x</bash-stdout>'],
    ['<bash-stderr>x</bash-stderr>'],
    ['  <task-notification>x</task-notification>'],
    ['two\nlines'],
    ['an escape \u001b[31m'],
    ['!ls'],
    ['/clear'],
    ['   '],
    ['w'.repeat(501)]
  ])('%j never leaves, and still holds its place', (text) => {
    expect(replayQueue([enq(text), enq('a')])).toEqual(['a'])
    expect(replayQueue([enq(text), enq('a'), deq])).toEqual(['a'])
  })

  it('a shown text and a queue text are compared trimmed', () => {
    expect(replayLines([queueOperation('enqueue', 'fix it ')])).toHaveLength(1)
    expect(
      replayLines([queueOperation('enqueue', 'fix it '), user('fix it', { parentUuid: null })])
    ).toEqual([])
  })

  it('keeps the newest 20, oldest first', () => {
    const texts = Array.from({ length: CHAT_QUEUED_MAX + 1 }, (_, i) => `m${i}`)
    expect(CHAT_QUEUED_MAX).toBe(20)
    expect(replayQueue(texts.map(enq))).toEqual(texts.slice(1))
  })
})

describe('I5: for any events', () => {
  const textArb = fc.constantFrom('a', 'b', 'c', NOTIFICATION, 'two\nlines', '!ls')
  const eventArb: fc.Arbitrary<QueueEvent> = fc.oneof(
    { weight: 5, arbitrary: fc.option(textArb).map(enq) },
    { weight: 1, arbitrary: fc.constant(deq) },
    { weight: 1, arbitrary: textArb.map(leave) },
    { weight: 1, arbitrary: textArb.map(shown) }
  )

  /** How often `text` may still be queued: one up for its enqueue, one down (never under zero) for
   *  a line that takes it out. */
  const bound = (events: readonly QueueEvent[], text: string): number =>
    events.reduce((n, e) => {
      if (e.kind === 'enqueue') return e.text === text ? n + 1 : n
      if (e.kind === 'dequeue') return n
      return e.text === text ? Math.max(0, n - 1) : n
    }, 0)

  it('no text comes out more often than it is still owed, at most 20, each one sendable', () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 80, size: 'max' }), (events) => {
        const out = replayQueue(events)
        expect(out.length).toBeLessThanOrEqual(CHAT_QUEUED_MAX)
        expect(out.filter((t) => !SendTextSchema.safeParse(t).success)).toEqual([])
        expect(out.filter((t) => t.startsWith('<'))).toEqual([])
        const over = out.filter((t) => out.filter((o) => o === t).length > bound(events, t))
        expect(over).toEqual([])
      }),
      { numRuns: 500 }
    )
  })
})

describe('I5: the queued list of a page', () => {
  const queuedOf = async (
    lines: readonly Built[]
  ): Promise<{ queued: string[]; skipped: number }> => {
    let skipped = 0
    const page = await buildPage(
      linesBackward(transcriptOf(lines), { lineMax: CHAT_LINE_MAX }),
      { uuid: null },
      {
        readMax: CHAT_PAGE_READ_MAX,
        pageBytesMax: CHAT_PAGE_BYTES_MAX,
        seams: { lexer: () => [], clock: () => 0, lexCache: createLexCache() },
        onSkipped: (n: number) => void (skipped += n),
        onLexFailed: () => undefined
      }
    )
    return { queued: page.queued, skipped }
  }

  const first = user('start', { parentUuid: null })

  it('replays the lines in file order and counts no queue line as skipped', async () => {
    const lines = [
      first,
      queueOperation('enqueue', 'a'),
      queueOperation('dequeue'),
      queueOperation('enqueue', 'b'),
      queueOperation('enqueue', 'c')
    ]
    await expect(queuedOf(lines)).resolves.toEqual({ queued: ['b', 'c'], skipped: 0 })
  })

  it('a message claude took mid turn is not queued', async () => {
    const lines = [first, queueOperation('enqueue', 'b'), queueOperation('enqueue', 'c')]
    const took = queuedCommand('b', { parentUuid: first.uuid })
    await expect(queuedOf([...lines, took])).resolves.toEqual({ queued: ['c'], skipped: 0 })
  })

  it('a message whose user line is off the branch is not queued', async () => {
    const answer = assistantText('ok', { parentUuid: first.uuid })
    const offBranch = user('b', { parentUuid: first.uuid })
    const next = assistantText('more', { parentUuid: answer.uuid })
    const queued = [first, answer, queueOperation('enqueue', 'b')]
    await expect(queuedOf([...queued, next])).resolves.toEqual({ queued: ['b'], skipped: 0 })
    await expect(queuedOf([...queued, offBranch, next])).resolves.toEqual({
      queued: [],
      skipped: 0
    })
  })
})
