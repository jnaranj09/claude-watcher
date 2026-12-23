// Invariant I9 of the phone Chat composer (spec docs/superpowers/specs/
// 2026-12-23-phone-chat-composer-design.md, "Invariants" and "Main"): a human `queued_command`
// shows once, as a prompt (or a command); a task notification, a peer or a meta one never shows,
// and no attachment line is counted as skipped.
// LOCKED once approved (docs/agent/invariants.lock): a builder never edits this file; changing an
// invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import {
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  type ChatItem
} from '../../shared/remote/chat'
import { buildPage, createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import { queuedCommand, queueOperation, type QueuedCommandFields } from './test/queueLines'
import {
  assistantText,
  itemIdOf,
  linesBackward,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

async function run(lines: readonly Built[]): Promise<{ items: ChatItem[]; skipped: number }> {
  let skipped = 0
  const page = await buildPage(
    linesBackward(transcriptOf(lines), { lineMax: CHAT_LINE_MAX }),
    { uuid: null },
    {
      readMax: CHAT_PAGE_READ_MAX,
      pageBytesMax: CHAT_PAGE_BYTES_MAX,
      seams: {
        lexer: (src) => new Lexer().lex(src),
        clock: () => 0,
        lexCache: createLexCache()
      },
      onSkipped: (n: number) => void (skipped += n),
      onLexFailed: () => undefined
    }
  )
  return { items: page.items, skipped }
}

/** A turn with `middle` on the parent chain between its prompt and its answer. */
function turn(prompt: unknown, fields?: QueuedCommandFields): [Built, Built, Built] {
  const first = user('first', { parentUuid: null })
  const middle = queuedCommand(prompt, { parentUuid: first.uuid }, fields)
  return [first, middle, assistantText('done', { parentUuid: middle.uuid })]
}

const kinds = (items: readonly ChatItem[]): string[] => items.map((i) => i.kind)

describe('I9: a human queued_command shows once, as a prompt', () => {
  it('at its place in the conversation', async () => {
    const lines = turn('mid turn')
    const r = await run([
      lines[0],
      queueOperation('enqueue', 'mid turn'),
      queueOperation('remove', 'mid turn'),
      lines[1],
      lines[2]
    ])
    expect(kinds(r.items)).toEqual(['prompt', 'prompt', 'answer'])
    expect(r.items[1]).toEqual({
      kind: 'prompt',
      id: expect.stringMatching(new RegExp(`^\\d+:${lines[1].uuid}$`)) as string,
      text: 'mid turn',
      cut: false
    })
    expect(r.skipped).toBe(0)
  })

  it('carries the id of its own line', async () => {
    const lines = turn('mid turn')
    const r = await run(lines)
    expect(r.items[1]?.id).toBe(itemIdOf(transcriptOf(lines), lines[1]))
  })

  it('with text and image parts, as a user line', async () => {
    const r = await run(
      turn([
        { type: 'text', text: 'look' },
        { type: 'image', source: {} }
      ])
    )
    expect(r.items[1]).toMatchObject({ kind: 'prompt', text: 'look\n\n[image]' })
    expect(r.skipped).toBe(0)
  })

  it('a slash command shows as a command', async () => {
    const r = await run(turn('<command-name>/review</command-name>'))
    expect(r.items[1]).toMatchObject({ kind: 'command', name: '/review' })
  })
})

describe('I9: every other attachment shows nothing', () => {
  // Each row is the human line with one thing changed; the unchanged line shows (the precondition).
  it.each<[string, QueuedCommandFields]>([
    [
      'a task notification',
      { attachment: { commandMode: 'task-notification', origin: { kind: 'task-notification' } } }
    ],
    [
      'a task notification mode with a human origin',
      { attachment: { commandMode: 'task-notification' } }
    ],
    ['a peer', { attachment: { origin: { kind: 'peer' } } }],
    ['no origin', { attachment: { origin: undefined } }],
    ['isMeta on the line', { line: { isMeta: true } }],
    ['isMeta on the attachment', { attachment: { isMeta: true } }],
    ['hook_success', { attachment: { type: 'hook_success' } }]
  ])('%s', async (_name, fields) => {
    expect(kinds((await run(turn('mid turn'))).items)).toEqual(['prompt', 'prompt', 'answer'])

    const r = await run(turn('mid turn', fields))
    expect(kinds(r.items)).toEqual(['prompt', 'answer'])
    expect(r.skipped).toBe(0)
  })
})
