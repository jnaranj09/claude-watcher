// Invariants I1 (main half), I2, I16 (main half) and I18 of the phone Chat view (spec 2026-12-16
// "Invariants"): Copy is exact (an answer's `raw` and its full text are the text as written; each
// code block's `text` is its body), the adapter never throws and never makes an invalid item, the
// adapter's output for hostile nesting is flat past `CHAT_BLOCK_DEPTH_MAX`, and a cut never splits a
// code point. Properties over generated transcripts (`test/transcriptBuilder.ts`); the real
// `marked` lexer behind the adapter's seam, a clock that never moves.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  CHAT_BLOCK_DEPTH_MAX,
  CHAT_BLOCKS_MAX,
  CHAT_ITEM_TEXT_MAX,
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  ChatItemSchema,
  type ChatBlock,
  type ChatItem,
  type Span
} from '../../shared/remote/chat'
import { answerFullText, buildPage, createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import {
  assistantText,
  chain,
  linesBackward,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

const lexer = (src: string): unknown[] => new Lexer().lex(src)

interface Run {
  items: ChatItem[]
  skipped: number
}

async function runText(text: string): Promise<Run> {
  let skipped = 0
  const out = await buildPage(
    linesBackward(text, { lineMax: CHAT_LINE_MAX }),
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

const run = (lines: readonly Built[]): Promise<Run> => runText(transcriptOf(lines))

function answerOf(items: readonly ChatItem[]): Extract<ChatItem, { kind: 'answer' }> {
  const a = items.find((i): i is Extract<ChatItem, { kind: 'answer' }> => i.kind === 'answer')
  if (a === undefined) throw new Error('no answer item')
  return a
}

function promptOf(items: readonly ChatItem[]): Extract<ChatItem, { kind: 'prompt' }> {
  const p = items.find((i): i is Extract<ChatItem, { kind: 'prompt' }> => i.kind === 'prompt')
  if (p === undefined) throw new Error('no prompt item')
  return p
}

/** Every `code` block, in document order (lists and quotes included). */
function codesIn(blocks: readonly ChatBlock[]): Array<Extract<ChatBlock, { kind: 'code' }>> {
  const out: Array<Extract<ChatBlock, { kind: 'code' }>> = []
  for (const b of blocks) {
    if (b.kind === 'code') out.push(b)
    else if (b.kind === 'quote') out.push(...codesIn(b.blocks))
    else if (b.kind === 'list') for (const item of b.items) out.push(...codesIn(item))
  }
  return out
}

function spanDepth(spans: readonly Span[]): number {
  let max = 0
  for (const s of spans) {
    const inner =
      s.kind === 'strong' || s.kind === 'emphasis' || s.kind === 'strike' || s.kind === 'link'
        ? spanDepth(s.spans)
        : 0
    max = Math.max(max, 1 + inner)
  }
  return max
}

/** The deepest block nesting (a top-level block is 1) and the deepest span nesting anywhere. */
function depths(blocks: readonly ChatBlock[]): { block: number; span: number } {
  let block = 0
  let span = 0
  for (const b of blocks) {
    let inner = { block: 0, span: 0 }
    if (b.kind === 'quote') inner = depths(b.blocks)
    else if (b.kind === 'list') {
      for (const item of b.items) {
        const d = depths(item)
        inner = { block: Math.max(inner.block, d.block), span: Math.max(inner.span, d.span) }
      }
    } else if (b.kind === 'heading' || b.kind === 'paragraph') inner.span = spanDepth(b.spans)
    else if (b.kind === 'table') {
      for (const cell of [...b.header, ...b.rows.flat()]) {
        inner.span = Math.max(inner.span, spanDepth(cell))
      }
    }
    block = Math.max(block, 1 + inner.block)
    span = Math.max(span, inner.span)
  }
  return { block, span }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function expectAllValid(items: readonly ChatItem[]): void {
  for (const item of items) expect(ChatItemSchema.safeParse(item).success).toBe(true)
}

// ---- I1: generated text and code bodies ------------------------------------------------------

const PROSE_CHARS = ['a', 'Z', 'q', ' ', '\t', 'é', '漢', '字', '😀', '.', ',', '?']
/** A prose line: starts with a letter (never indented code, never a fence), unicode and tabs. */
const proseArb = fc
  .string({ unit: fc.constantFrom(...PROSE_CHARS), maxLength: 40 })
  .map((s) => `w${s}`)

const noBreaks = (s: string): boolean =>
  !s.includes('\r') && !s.includes('\n') && !s.includes(String.fromCharCode(0))
const BODY_CHARS = ['`', '~', '\t', ' ', 'a', 'é', '漢', '😀', '<', '>', '*', '_', '#', '[', '\\']
const bodyLineArb = fc
  .tuple(
    fc.constantFrom('', '', '```', '```js', '~~~', '````', '  ```'),
    fc.string({ unit: fc.constantFrom(...BODY_CHARS), maxLength: 20 }),
    fc.string({ unit: 'grapheme', maxLength: 6 })
  )
  .map(([lead, mid, tail]) => `${lead}${mid}${tail}`)
  .filter(noBreaks)
/** Inside a list item: no blank line, no leading whitespace and no tab (marked strips the item's
 *  indent; the body is still taken byte for byte). */
const listBodyLineArb = bodyLineArb.filter(
  (l) => l.length > 0 && !/^\s/.test(l) && !l.includes('\t')
)

type Segment =
  | { kind: 'prose'; text: string }
  | { kind: 'code'; place: 'top' | 'ul' | 'ol'; body: string[]; tilde: boolean; lang: string }

const codeArb = fc.oneof(
  fc.record({
    kind: fc.constant('code' as const),
    place: fc.constant('top' as const),
    body: fc.array(bodyLineArb, { maxLength: 5 }),
    tilde: fc.boolean(),
    lang: fc.constantFrom('', 'ts', 'py', 'sh')
  }),
  fc.record({
    kind: fc.constant('code' as const),
    place: fc.constantFrom('ul' as const, 'ol' as const),
    body: fc.array(listBodyLineArb, { minLength: 1, maxLength: 4 }),
    tilde: fc.boolean(),
    lang: fc.constantFrom('', 'ts', 'py', 'sh')
  })
)
const segmentArb: fc.Arbitrary<Segment> = fc.oneof(
  proseArb.map((text) => ({ kind: 'prose' as const, text })),
  codeArb
)

/** A fence the body cannot close: `~~~` when the body has no `~`, else more backticks than any
 *  run of backticks in the body. */
function fenceFor(body: readonly string[], tilde: boolean): string {
  const text = body.join('\n')
  if (tilde && !text.includes('~')) return '~~~'
  const run = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))
  return '`'.repeat(Math.max(3, run + 1))
}

function render(seg: Segment): string {
  if (seg.kind === 'prose') return seg.text
  const fence = fenceFor(seg.body, seg.tilde)
  const block = [`${fence}${seg.lang}`, ...seg.body, fence]
  if (seg.place === 'top') return block.join('\n')
  const marker = seg.place === 'ul' ? '- ' : '1. '
  const indent = ' '.repeat(marker.length)
  return [`${marker}item`, ...block.map((l) => `${indent}${l}`)].join('\n')
}

const docArb = fc.record({
  segments: fc.array(segmentArb, { minLength: 1, maxLength: 6 }),
  trailingNewline: fc.boolean()
})

describe('I1: Copy is exact (main half)', () => {
  it("an answer's raw and its full text are the generated text; each code block's text is its body", async () => {
    await fc.assert(
      fc.asyncProperty(docArb, async ({ segments, trailingNewline }) => {
        const text = segments.map(render).join('\n\n') + (trailingNewline ? '\n' : '')
        const lines = chain(
          (p) => user('show me', { parentUuid: p }),
          (p) => assistantText(text, { parentUuid: p })
        )
        const answer = answerOf((await run(lines)).items)
        expect(answer.raw).toBe(text)
        expect(answer.cut).toBe(false)
        expect(answerFullText(lines[1]?.line ?? '')).toBe(text)
        const bodies = segments.flatMap((s) => (s.kind === 'code' ? [s.body.join('\n')] : []))
        const codes = codesIn(answer.blocks)
        expect(codes.map((c) => c.text)).toEqual(bodies)
        expect(codes.every((c) => !c.cut)).toBe(true)
      }),
      { numRuns: 150 }
    )
  })
})

// ---- I2: never throws, never an invalid item ---------------------------------------------------

const isJson = (s: string): boolean => {
  try {
    JSON.parse(s)
    return true
  } catch {
    return false
  }
}

describe('I2: any line yields schema-valid items or a counted skip', () => {
  const prompt = user('start', { parentUuid: null })

  it('a line that is not JSON is a counted skip, and the rest stays valid', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc
          .string({ minLength: 1, maxLength: 200 })
          .filter((s) => !s.includes('\n') && s.trim() !== '' && !isJson(s)),
        async (garbage) => {
          const r = await runText(`${prompt.line}\n${garbage}\n`)
          expectAllValid(r.items)
          expect(r.skipped).toBeGreaterThanOrEqual(1)
        }
      ),
      { numRuns: 200 }
    )
  })

  it('a JSON value that is not an object is a counted skip', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.jsonValue().filter((v) => typeof v !== 'object' || v === null || Array.isArray(v)),
        async (value) => {
          const r = await runText(`${prompt.line}\n${JSON.stringify(value)}\n`)
          expectAllValid(r.items)
          expect(r.skipped).toBeGreaterThanOrEqual(1)
        }
      ),
      { numRuns: 200 }
    )
  })

  it('any JSON line yields only schema-valid items', async () => {
    await fc.assert(
      fc.asyncProperty(fc.json(), async (json) => {
        expectAllValid((await runText(`${prompt.line}\n${json}\n`)).items)
      }),
      { numRuns: 200 }
    )
  })

  const blockArb = fc.record(
    {
      type: fc.constantFrom(
        'text',
        'tool_use',
        'thinking',
        'image',
        'tool_result',
        'fixture-block'
      ),
      text: fc.oneof(fc.string(), fc.jsonValue()),
      name: fc.jsonValue(),
      input: fc.jsonValue(),
      content: fc.jsonValue()
    },
    { requiredKeys: ['type'] }
  )
  const knownEntryArb = fc.record(
    {
      type: fc.constantFrom('user', 'assistant', 'system', 'attachment'),
      parentUuid: fc.constantFrom(prompt.uuid, null),
      uuid: fc.uuid(),
      isSidechain: fc.jsonValue(),
      isMeta: fc.jsonValue(),
      isCompactSummary: fc.jsonValue(),
      isApiErrorMessage: fc.jsonValue(),
      subtype: fc.oneof(fc.constant('compact_boundary'), fc.jsonValue()),
      logicalParentUuid: fc.oneof(fc.constant(prompt.uuid), fc.jsonValue()),
      message: fc.oneof(
        fc.jsonValue(),
        fc.record({
          role: fc.constantFrom('user', 'assistant'),
          content: fc.oneof(fc.string(), fc.array(blockArb, { maxLength: 4 }))
        })
      )
    },
    { requiredKeys: ['type', 'uuid'] }
  )

  it('a known entry with random fields yields only schema-valid items', async () => {
    await fc.assert(
      fc.asyncProperty(knownEntryArb, async (entry) => {
        expectAllValid((await runText(`${prompt.line}\n${JSON.stringify(entry)}\n`)).items)
      }),
      { numRuns: 300 }
    )
  })

  const deepList = Array.from({ length: 5000 }, (_, i) => `${'  '.repeat(i)}- x`).join('\n')
  it.each([
    ['5000 nested >', '> '.repeat(5000) + 'x'],
    ['deep lists', deepList],
    ['a long run of *', '*'.repeat(20_000)],
    ['a long run of _', '_a'.repeat(10_000)],
    ['a long run of [', '['.repeat(20_000)],
    ['a long run of backticks', '`'.repeat(20_000)]
  ])('the pathological answer (%s) yields schema-valid items', async (_name, text) => {
    const r = await run(
      chain(
        (p) => user('q', { parentUuid: p }),
        (p) => assistantText(text, { parentUuid: p })
      )
    )
    expectAllValid(r.items)
    expect(r.items.map((i) => i.kind)).toEqual(['prompt', 'answer'])
  })
})

// ---- I16 (main half): flat beyond depth 8 ------------------------------------------------------

describe('I16 (main half): hostile nesting comes out schema-valid and flat past the depth cap', () => {
  const deepList = Array.from({ length: 5000 }, (_, i) => `${'  '.repeat(i)}- x`).join('\n')
  it.each([
    ["'> '.repeat(16000)", '> '.repeat(16000)],
    ['a 5000-deep list', deepList],
    ['200 nested emphasis', `${'*_'.repeat(200)}x${'_*'.repeat(200)}`]
  ])('%s', async (_name, text) => {
    const r = await run(
      chain(
        (p) => user('q', { parentUuid: p }),
        (p) => assistantText(text, { parentUuid: p })
      )
    )
    expectAllValid(r.items)
    const d = depths(answerOf(r.items).blocks)
    expect(d.block).toBeLessThanOrEqual(CHAT_BLOCK_DEPTH_MAX)
    expect(d.span).toBeLessThanOrEqual(CHAT_BLOCK_DEPTH_MAX)
  })
})

describe('I16 (main half): blocks past CHAT_BLOCKS_MAX are dropped', () => {
  it.each([
    ['600 one-word paragraphs', Array.from({ length: 600 }, (_, i) => `w${i}`).join('\n\n')],
    ['600 rules', Array.from({ length: 600 }, () => '---').join('\n\n')]
  ])('%s (under 16 KiB): at most 400 blocks, blocksCut, schema-valid', async (_name, text) => {
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(16 * 1024)
    const r = await run(
      chain(
        (p) => user('q', { parentUuid: p }),
        (p) => assistantText(text, { parentUuid: p })
      )
    )
    expectAllValid(r.items)
    const answer = answerOf(r.items)
    expect(answer.blocks.length).toBeLessThanOrEqual(CHAT_BLOCKS_MAX)
    expect(answer.blocks.length).toBeGreaterThan(0)
    expect(answer.blocksCut).toBe(true)
    expect(answer.cut).toBe(false)
  })
})

// ---- I18: a cut never splits a code point ------------------------------------------------------

const CUT_CHARS = ['😀', '漢', 'a', 'é', '\n', '𝄞']

/** `pattern` repeated until the text holds at least `bytes` UTF-8 bytes. */
function textOfBytes(pattern: readonly string[], bytes: number): string {
  let out = ''
  let n = 0
  let i = 0
  while (n < bytes) {
    const ch = pattern[i % pattern.length] ?? 'a'
    out += ch
    n += Buffer.byteLength(ch, 'utf8')
    i += 1
  }
  return out
}

describe('I18: a cut never splits a code point', () => {
  it("every cut item's raw is well-formed, within the cap and a prefix of the full text", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...CUT_CHARS), { minLength: 1, maxLength: 8 }),
        fc.integer({ min: CHAT_ITEM_TEXT_MAX - 64, max: CHAT_ITEM_TEXT_MAX + 64 }),
        async (pattern, bytes) => {
          const text = textOfBytes(pattern, bytes)
          const r = await run(
            chain(
              (p) => user(text, { parentUuid: p }),
              (p) => assistantText(text, { parentUuid: p })
            )
          )
          const answer = answerOf(r.items)
          const prompt = promptOf(r.items)
          for (const [kept, cut] of [
            [answer.raw, answer.cut],
            [prompt.text, prompt.cut]
          ] as const) {
            expect(LONE_SURROGATE.test(kept)).toBe(false)
            expect(text.startsWith(kept)).toBe(true)
            expect(Buffer.byteLength(kept, 'utf8')).toBeLessThanOrEqual(CHAT_ITEM_TEXT_MAX)
            expect(cut).toBe(kept !== text)
          }
        }
      ),
      { numRuns: 60 }
    )
  })
})
