// Invariants I16 (schema half) and I6 (schema half) of the phone Chat view (spec 2026-12-16
// "Invariants", "Wire"; D8, ADR 0003, ADR 0004 decision 3). I16: a `ChatBlock` tree deeper than
// `CHAT_BLOCK_DEPTH_MAX` (blocks, or spans) or longer than `CHAT_BLOCKS_MAX` fails the schema both
// ends parse with. I6: the `chat.page` and `chat.item` bodies are `.strict()` and no schema of them
// has a path field.
// Depth is counted with the outermost block (or span) as level 1: a paragraph alone is 1, a quote
// holding a paragraph is 2.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  CHAT_BLOCK_DEPTH_MAX,
  CHAT_BLOCKS_MAX,
  ChatItemBodySchema,
  ChatItemSchema,
  ChatPageBodySchema,
  ChatPageSchema,
  ChatTargetSchema,
  type ChatBlock,
  type Span
} from './chat'

const SESSION = '0f170000-0000-4000-8000-0000000000aa'
const ITEM_ID = `120:0f170000-0000-4000-8000-0000000000bb`

const text = (t: string): Span => ({ kind: 'text', text: t })
const paragraph = (spans: Span[] = [text('x')]): ChatBlock => ({ kind: 'paragraph', spans })

/** `depth` levels of quotes, the innermost a paragraph. */
function quoteTree(depth: number): ChatBlock {
  return depth <= 1 ? paragraph() : { kind: 'quote', blocks: [quoteTree(depth - 1)] }
}
/** `depth` levels of lists, the innermost item a paragraph. */
function listTree(depth: number): ChatBlock {
  return depth <= 1
    ? paragraph()
    : { kind: 'list', ordered: false, start: null, items: [[listTree(depth - 1)]] }
}
/** `depth` levels of spans (strong, emphasis, strike, link in turn), the innermost text. */
function spanTree(depth: number): Span {
  if (depth <= 1) return text('x')
  const inner = [spanTree(depth - 1)]
  const kinds = [
    { kind: 'strong', spans: inner },
    { kind: 'emphasis', spans: inner },
    { kind: 'strike', spans: inner },
    { kind: 'link', href: 'https://x.example', spans: inner }
  ] as const
  return kinds[depth % kinds.length] as Span
}

const answer = (
  blocks: ChatBlock[]
): {
  kind: 'answer'
  id: string
  blocks: ChatBlock[]
  blocksCut: boolean
  raw: string
  cut: boolean
} => ({
  kind: 'answer' as const,
  id: ITEM_ID,
  blocks,
  blocksCut: false,
  raw: 'x',
  cut: false
})
const page = (
  blocks: ChatBlock[]
): { sessionId: string; items: unknown[]; earlier: null; gap: boolean } => ({
  sessionId: SESSION,
  items: [answer(blocks)],
  earlier: null,
  gap: false
})

/** Parsed by the item schema and inside a page (both ends parse with these). */
function accepts(blocks: ChatBlock[]): boolean {
  const item = ChatItemSchema.safeParse(answer(blocks)).success
  const whole = ChatPageSchema.safeParse(page(blocks)).success
  expect(item).toBe(whole)
  return item
}

describe('I16 (schema half): depth and length caps', () => {
  it('the caps are the spec values', () => {
    expect(CHAT_BLOCK_DEPTH_MAX).toBe(8)
    expect(CHAT_BLOCKS_MAX).toBe(400)
  })

  it.each([
    ['quotes', quoteTree],
    ['lists', listTree]
  ])('blocks nested %s: depth 8 passes, depth 9 fails', (_n, tree) => {
    expect(accepts([tree(CHAT_BLOCK_DEPTH_MAX)])).toBe(true)
    expect(accepts([tree(CHAT_BLOCK_DEPTH_MAX + 1)])).toBe(false)
  })

  it('spans: depth 8 passes, depth 9 fails (in a paragraph, a heading and a table cell)', () => {
    const ok = spanTree(CHAT_BLOCK_DEPTH_MAX)
    const deep = spanTree(CHAT_BLOCK_DEPTH_MAX + 1)
    expect(accepts([paragraph([ok])])).toBe(true)
    expect(accepts([paragraph([deep])])).toBe(false)
    expect(accepts([{ kind: 'heading', level: 2, spans: [deep] }])).toBe(false)
    expect(
      accepts([{ kind: 'table', align: [null], header: [[deep]], rows: [[[text('a')]]] }])
    ).toBe(false)
  })

  it('400 blocks pass, 401 fail', () => {
    const many = (n: number): ChatBlock[] => Array.from({ length: n }, () => paragraph())
    expect(accepts(many(CHAT_BLOCKS_MAX))).toBe(true)
    expect(accepts(many(CHAT_BLOCKS_MAX + 1))).toBe(false)
  })

  it('a block kind the wire does not have (html) fails', () => {
    expect(accepts([{ kind: 'html', text: '<b>x</b>' } as unknown as ChatBlock])).toBe(false)
  })
})

/** Every property name anywhere in a JSON schema. */
function propertyNames(node: unknown, out: Set<string> = new Set()): Set<string> {
  if (node === null || typeof node !== 'object') return out
  const children = Array.isArray(node) ? node : Object.values(node)
  const props = (node as { properties?: unknown }).properties
  if (!Array.isArray(node) && props !== null && typeof props === 'object') {
    for (const name of Object.keys(props)) out.add(name)
  }
  for (const child of children) propertyNames(child, out)
  return out
}

describe('I6 (schema half): the bodies name no path', () => {
  const live = { kind: 'live', terminalId: 't1' }
  const past = { kind: 'past', id: SESSION }

  it('good bodies parse', () => {
    expect(ChatPageBodySchema.safeParse({ target: live }).success).toBe(true)
    expect(ChatPageBodySchema.safeParse({ target: past, before: 'v1.x.1.y' }).success).toBe(true)
    expect(ChatItemBodySchema.safeParse({ target: past, itemId: ITEM_ID }).success).toBe(true)
  })

  it.each(['path', 'transcriptPath', 'file', 'cwd'])(
    'a body or a target with an extra %s key fails (strict)',
    (key) => {
      expect(ChatPageBodySchema.safeParse({ target: live, [key]: '/etc/passwd' }).success).toBe(
        false
      )
      expect(
        ChatItemBodySchema.safeParse({ target: past, itemId: ITEM_ID, [key]: '/x' }).success
      ).toBe(false)
      expect(ChatTargetSchema.safeParse({ ...past, [key]: '/x' }).success).toBe(false)
      expect(ChatTargetSchema.safeParse({ ...live, [key]: '/x' }).success).toBe(false)
    }
  )

  it.each(['../../etc/passwd', 'not-a-uuid', `${SESSION}/..`, ''])(
    'a Past target id that is not a session UUID (%s) fails',
    (id) => {
      expect(ChatTargetSchema.safeParse({ kind: 'past', id }).success).toBe(false)
    }
  )

  it('the cursor and the item id are bounded (256 and 80 characters)', () => {
    expect(ChatPageBodySchema.safeParse({ target: live, before: 'c'.repeat(256) }).success).toBe(
      true
    )
    expect(ChatPageBodySchema.safeParse({ target: live, before: 'c'.repeat(257) }).success).toBe(
      false
    )
    expect(ChatItemBodySchema.safeParse({ target: live, itemId: 'i'.repeat(81) }).success).toBe(
      false
    )
  })

  it('no property of either body schema is a path', () => {
    for (const schema of [ChatPageBodySchema, ChatItemBodySchema]) {
      const names = propertyNames(z.toJSONSchema(schema))
      expect(names.size).toBeGreaterThan(0)
      for (const name of names) expect(name.toLowerCase()).not.toMatch(/path|file|dir|cwd/)
    }
  })
})
