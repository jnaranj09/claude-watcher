// Invariant I22 of the phone Chat view (spec 2026-12-16 "Invariants"; D6, D42, E29): on today's
// transcript shapes the skip count is 0. Generated lines of every known shape (each user tag,
// `attachment`, the boundary, `isMeta`, `thinking`, file-history and summary lines) count no skip;
// one entry of an unknown `type` counts exactly 1; the command and prompt rules give the items the
// spec lists in "Main".
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, expect, it } from 'vitest'
import {
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  type ChatItem
} from '../../shared/remote/chat'
import { buildPage, createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import {
  apiError,
  assistantBlocks,
  assistantText,
  attachment,
  chain,
  compactBoundary,
  compactSummary,
  fileHistory,
  interrupt,
  linesBackward,
  meta,
  summary,
  system,
  toolResult,
  toolUse,
  transcriptOf,
  unknownType,
  user,
  userBlocks,
  type Built
} from './test/transcriptBuilder'

const lexer = (src: string): unknown[] => new Lexer().lex(src)

async function run(lines: readonly Built[]): Promise<{ items: ChatItem[]; skipped: number }> {
  let skipped = 0
  const out = await buildPage(
    linesBackward(transcriptOf(lines), { lineMax: CHAT_LINE_MAX }),
    { uuid: null },
    {
      readMax: CHAT_PAGE_READ_MAX,
      pageBytesMax: CHAT_PAGE_BYTES_MAX,
      seams: { lexer, clock: () => 0, lexCache: createLexCache() },
      onSkipped: (n: number) => void (skipped += n),
      onLexFailed: () => undefined
    }
  )
  return { items: out.items, skipped }
}

type Maker = (parentUuid: string | null) => Built

/** One line of every shape today's transcripts hold, in a plausible order. */
function everyKnownShape(extra: Maker[] = []): Built[] {
  const lines = chain(
    (p) => user('hello', { parentUuid: p }),
    (p) =>
      userBlocks(
        [
          { type: 'text', text: 'first part' },
          { type: 'text', text: 'second part' }
        ],
        { parentUuid: p }
      ),
    (p) =>
      userBlocks(
        [
          { type: 'text', text: 'look at this' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
        ],
        { parentUuid: p }
      ),
    (p) => user('<bash-input>ls -la</bash-input>', { parentUuid: p }),
    (p) => user('<bash-stdout>out</bash-stdout><bash-stderr></bash-stderr>', { parentUuid: p }),
    (p) =>
      user(
        '<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args></command-args>',
        { parentUuid: p }
      ),
    (p) => user('<local-command-stdout>done</local-command-stdout>', { parentUuid: p }),
    (p) => user('<local-command-stderr>failed</local-command-stderr>', { parentUuid: p }),
    (p) => meta('<local-command-caveat>Caveat: fixture.</local-command-caveat>', { parentUuid: p }),
    (p) =>
      user(
        '<command-message>skill-x is running…</command-message>\n<command-name>/skill-x</command-name>',
        { parentUuid: p }
      ),
    (p) => user('<command-message>loading</command-message>', { parentUuid: p }),
    (p) => meta('<system-reminder>fixture</system-reminder>', { parentUuid: p }),
    (p) => meta('plain meta text', { parentUuid: p }),
    (p) => user('<task-notification>done</task-notification>', { parentUuid: p }),
    (p) => attachment({ parentUuid: p }),
    (p) => system({ parentUuid: p }),
    (p) =>
      assistantBlocks([{ type: 'thinking', thinking: 'hmm', signature: 'sig' }], {
        parentUuid: p
      }),
    (p) => assistantText('an answer', { parentUuid: p }),
    (p) => toolUse('Bash', { parentUuid: p }),
    (p) => toolResult(20, { parentUuid: p }),
    (p) => toolUse('Read', { parentUuid: p }),
    (p) => toolResult(20, { parentUuid: p }),
    (p) =>
      assistantBlocks(
        [
          { type: 'text', text: 'text and a call on one line' },
          { type: 'tool_use', id: 'toolu_fixture', name: 'Grep', input: {} }
        ],
        { parentUuid: p }
      ),
    (p) => toolResult(20, { parentUuid: p }),
    (p) => interrupt({ parentUuid: p }, true),
    (p) => interrupt({ parentUuid: p }),
    (p) => apiError({ parentUuid: p }),
    (p) => compactBoundary(p ?? ''),
    (p) => compactSummary({ parentUuid: p }),
    ...extra,
    (p) => user('after', { parentUuid: p })
  )
  // File-history and summary lines carry no uuid and sit outside the chain.
  return [fileHistory(), ...lines.slice(0, 10), summary(), ...lines.slice(10)]
}

const EXPECTED_KINDS = [
  'prompt',
  'prompt',
  'prompt',
  'prompt',
  'command',
  'command',
  'answer',
  'tools',
  'answer',
  'tools',
  'interrupted',
  'interrupted',
  'apiError',
  'compacted',
  'prompt'
]

describe('I22: on today’s shapes the skip count is 0', () => {
  it('every known shape counts no skip and gives the items of the spec’s rules', async () => {
    const r = await run(everyKnownShape())
    expect(r.skipped).toBe(0)
    expect(r.items.map((i: ChatItem) => i.kind)).toEqual(EXPECTED_KINDS)
  })

  it('one entry of an unknown type counts exactly 1 and changes no item', async () => {
    const r = await run(everyKnownShape([(p) => unknownType({ parentUuid: p })]))
    expect(r.skipped).toBe(1)
    expect(r.items.map((i: ChatItem) => i.kind)).toEqual(EXPECTED_KINDS)
  })

  it('the prompt rules: plain text, text blocks joined with a blank line, [image], and ! for bash', async () => {
    const prompts = (await run(everyKnownShape())).items.filter(
      (i): i is Extract<ChatItem, { kind: 'prompt' }> => i.kind === 'prompt'
    )
    expect(prompts[0]?.text).toBe('hello')
    expect(prompts[1]?.text).toBe('first part\n\nsecond part')
    expect(prompts[2]?.text.startsWith('look at this')).toBe(true)
    expect(prompts[2]?.text).toContain('[image]')
    expect(prompts[3]?.text).toBe('! ls -la')
    expect(prompts[4]?.text).toBe('after')
  })

  it('the command rules: <command-name> first, and a skill command (<command-message> then <command-name>)', async () => {
    const commands = (await run(everyKnownShape())).items.filter(
      (i): i is Extract<ChatItem, { kind: 'command' }> => i.kind === 'command'
    )
    expect(commands.map((c) => c.name)).toEqual(['/clear', '/skill-x'])
  })

  it('the fold rule: calls between two non-tool items fold once; a call on a text line folds with id :1', async () => {
    const items = (await run(everyKnownShape())).items
    const folds = items.filter((i): i is Extract<ChatItem, { kind: 'tools' }> => i.kind === 'tools')
    expect(folds.map((f) => ({ names: f.names, count: f.count, more: f.more }))).toEqual([
      { names: ['Bash', 'Read'], count: 2, more: false },
      { names: ['Grep'], count: 1, more: false }
    ])
    const both = items.find(
      (i): i is Extract<ChatItem, { kind: 'answer' }> =>
        i.kind === 'answer' && i.raw === 'text and a call on one line'
    )
    expect(folds[1]?.id).toBe(`${both?.id ?? ''}:1`)
  })
})
