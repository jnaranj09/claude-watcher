// The adapter's span depth cap (`blocks.ts` `containerSpan`, spec 2026-12-16 "Main", I16): deep
// emphasis, strike and links in one answer stay within `CHAT_BLOCK_DEPTH_MAX` span levels, so the
// item still passes `ChatItemSchema` (main's output check). Without the cap one such answer fails
// that check and every page holding it answers `internal`. Real `marked` lexer.
import { describe, expect, it } from 'vitest'
import {
  CHAT_BLOCK_DEPTH_MAX,
  ChatItemSchema,
  type ChatBlock,
  type Span
} from '../../shared/remote/chat'
import { toBlocks } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'

const lexer = (src: string): unknown[] => new Lexer().lex(src)

const LEVELS = 14

/** `levels` spans nested inside each other, alternating the two markers. */
function nested(
  levels: number,
  outer: (s: string) => string,
  inner: (s: string) => string
): string {
  let s = 'core'
  for (let i = 0; i < levels; i += 1) s = i % 2 === 0 ? inner(`a ${s} b`) : outer(`a ${s} b`)
  return s
}

const strong = (s: string): string => `**${s}**`
const emphasis = (s: string): string => `*${s}*`
const strike = (s: string): string => `~~${s}~~`

function spanDepth(spans: readonly Span[]): number {
  let max = 0
  for (const s of spans) {
    const inner = 'spans' in s ? spanDepth(s.spans) : 0
    max = Math.max(max, 1 + inner)
  }
  return max
}

function deepestSpan(blocks: readonly ChatBlock[]): number {
  let max = 0
  for (const b of blocks) {
    if (b.kind === 'paragraph' || b.kind === 'heading') max = Math.max(max, spanDepth(b.spans))
    if (b.kind === 'quote') max = Math.max(max, deepestSpan(b.blocks))
    if (b.kind === 'list') for (const item of b.items) max = Math.max(max, deepestSpan(item))
  }
  return max
}

describe('span depth cap: deep inline markup stays a valid item', () => {
  it.each([
    ['strong and emphasis', nested(LEVELS, strong, emphasis)],
    ['strike and emphasis', nested(LEVELS, strike, emphasis)],
    [
      'a link around strong and emphasis',
      `[x ${nested(LEVELS, strong, emphasis)} y](https://example.com/)`
    ]
  ])(
    '%s nested 14 deep: span depth ≤ the cap and the answer passes ChatItemSchema',
    (_n, markdown) => {
      const { blocks, blocksCut } = toBlocks(markdown, { lexer })
      expect(deepestSpan(blocks)).toBeGreaterThan(1)
      expect(deepestSpan(blocks)).toBeLessThanOrEqual(CHAT_BLOCK_DEPTH_MAX)
      const item = { kind: 'answer', id: 'a', blocks, blocksCut, raw: markdown, cut: false }
      expect(ChatItemSchema.safeParse(item).success).toBe(true)
    }
  )

  it('the text past the cap is kept as raw text, not dropped', () => {
    const markdown = nested(LEVELS, strong, emphasis)
    const { blocks } = toBlocks(markdown, { lexer })
    expect(JSON.stringify(blocks)).toContain('core')
  })
})
