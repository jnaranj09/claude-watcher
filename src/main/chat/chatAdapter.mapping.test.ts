// Invariant I26 (main half) of the phone Chat view (spec 2026-12-16 "Invariants"; ADR 0004, E4,
// E5, E19, E29): the token mapping. One markdown sample per kind with its exact `ChatBlock`; raw
// HTML stays text; a token the mapping does not know becomes a paragraph of its raw text. Also: a
// 20 KiB plain answer is not cut but its blocks are (`blocksCut`); a fold of 9 unique tool names
// says `more`; a skill command is one `command` item.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, expect, it } from 'vitest'
import {
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  type ChatBlock,
  type ChatItem,
  type Span
} from '../../shared/remote/chat'
import { buildPage, createLexCache, toBlocks } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import {
  assistantText,
  chain,
  linesBackward,
  toolResult,
  toolUse,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

const lexer = (src: string): unknown[] => new Lexer().lex(src)
const seams = (
  lex: (src: string) => unknown[] = lexer
): {
  lexer: (src: string) => unknown[]
  clock: () => number
  lexCache: ReturnType<typeof createLexCache>
} => ({
  lexer: lex,
  clock: () => 0,
  lexCache: createLexCache()
})

const t = (text: string): Span => ({ kind: 'text', text })
const para = (...spans: Span[]): ChatBlock => ({ kind: 'paragraph', spans })

async function run(lines: readonly Built[]): Promise<ChatItem[]> {
  const out = await buildPage(
    linesBackward(transcriptOf(lines), { lineMax: CHAT_LINE_MAX }),
    { uuid: null },
    {
      readMax: CHAT_PAGE_READ_MAX,
      pageBytesMax: CHAT_PAGE_BYTES_MAX,
      seams: seams(),
      onSkipped: () => undefined,
      onLexFailed: () => undefined
    }
  )
  return out.items
}

describe('I26 (main half): the token mapping', () => {
  it.each<[string, string, ChatBlock[]]>([
    ['a plain paragraph', 'plain words', [para(t('plain words'))]],
    ['heading level 1', '# One', [{ kind: 'heading', level: 1, spans: [t('One')] }]],
    ['heading level 6', '###### Six', [{ kind: 'heading', level: 6, spans: [t('Six')] }]],
    ['a rule', '---', [{ kind: 'rule' }]],
    [
      'an ordered list with start 3',
      '3. three\n4. four',
      [
        {
          kind: 'list',
          ordered: true,
          start: 3,
          items: [[para(t('three'))], [para(t('four'))]]
        }
      ]
    ],
    [
      'a nested list',
      '- a\n  - b',
      [
        {
          kind: 'list',
          ordered: false,
          start: null,
          items: [
            [para(t('a')), { kind: 'list', ordered: false, start: null, items: [[para(t('b'))]] }]
          ]
        }
      ]
    ],
    [
      'a table with left, center, right and no alignment',
      '| l | c | r | n |\n|:--|:-:|--:|---|\n| 1 | 2 | 3 | 4 |',
      [
        {
          kind: 'table',
          align: ['left', 'center', 'right', null],
          header: [[t('l')], [t('c')], [t('r')], [t('n')]],
          rows: [[[t('1')], [t('2')], [t('3')], [t('4')]]]
        }
      ]
    ],
    ['a quote', '> q', [{ kind: 'quote', blocks: [para(t('q'))] }]],
    ['strong', '**s**', [para({ kind: 'strong', spans: [t('s')] })]],
    ['emphasis', '*e*', [para({ kind: 'emphasis', spans: [t('e')] })]],
    ['strike', '~~d~~', [para({ kind: 'strike', spans: [t('d')] })]],
    ['inline code', '`c`', [para({ kind: 'code', text: 'c' })]],
    [
      'a link',
      '[l](https://x.example/p)',
      [para({ kind: 'link', href: 'https://x.example/p', spans: [t('l')] })]
    ],
    ['a hard break', 'a  \nb', [para(t('a'), { kind: 'break' }, t('b'))]],
    [
      'a fenced block with a language',
      '```ts\nconst a = 1\n```',
      [{ kind: 'code', lang: 'ts', text: 'const a = 1', cut: false }]
    ],
    [
      'a fenced block without a language',
      '```\nplain\n```',
      [{ kind: 'code', lang: null, text: 'plain', cut: false }]
    ]
  ])('%s', (_name, markdown, expected) => {
    const out = toBlocks(markdown, seams())
    expect(out.blocks).toEqual(expected)
    expect(out.blocksCut).toBe(false)
  })

  it('raw <b>x</b> stays text: one paragraph of text spans that read <b>x</b>', () => {
    const out = toBlocks('<b>x</b>', seams())
    expect(out.blocks).toHaveLength(1)
    const block = out.blocks[0] as ChatBlock
    expect(block.kind).toBe('paragraph')
    const spans = (block as Extract<ChatBlock, { kind: 'paragraph' }>).spans
    expect(spans.every((s: Span) => s.kind === 'text')).toBe(true)
    expect(spans.map((s: Span) => (s as Extract<Span, { kind: 'text' }>).text).join('')).toBe(
      '<b>x</b>'
    )
  })

  it('an unknown token becomes a paragraph of its raw text', () => {
    const out = toBlocks(
      'zzz',
      seams(() => [{ type: 'fixture-token', raw: 'zzz' }])
    )
    expect(out.blocks).toEqual([para(t('zzz'))])
  })

  it('a 20 KiB plain answer is not cut, its blocks are (blocksCut)', async () => {
    const text = 'word '.repeat(4096)
    const items = await run(
      chain(
        (p) => user('q', { parentUuid: p }),
        (p) => assistantText(text, { parentUuid: p })
      )
    )
    expect(items[1]).toMatchObject({ kind: 'answer', raw: text, cut: false, blocksCut: true })
  })

  it('a fold of 9 unique tool names keeps 8 names and says more', async () => {
    const names = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9']
    const items = await run(
      chain(
        (p) => user('q', { parentUuid: p }),
        ...names.flatMap((name) => [
          (p: string | null) => toolUse(name, { parentUuid: p }),
          (p: string | null) => toolResult(10, { parentUuid: p })
        ]),
        (p) => assistantText('done', { parentUuid: p })
      )
    )
    expect(items[1]).toMatchObject({
      kind: 'tools',
      names: names.slice(0, 8),
      more: true,
      count: 9
    })
  })

  it('a skill command (<command-message> then <command-name>) is one command item', async () => {
    const items = await run([
      user(
        '<command-message>brainstorm is running…</command-message>\n<command-name>/brainstorm</command-name>\n<command-args>x</command-args>',
        { parentUuid: null }
      )
    ])
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'command', name: '/brainstorm' })
  })
})
