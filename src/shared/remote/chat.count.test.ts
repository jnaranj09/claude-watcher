import { describe, expect, it } from 'vitest'
import { CHAT_BLOCKS_MAX, ChatBlocksSchema, type ChatBlock } from './chat'

const p: ChatBlock = { kind: 'paragraph', spans: [{ kind: 'text', text: 'x' }] }

describe('CHAT_BLOCKS_MAX counts nested blocks', () => {
  it('a list of 400 one-paragraph items is 401 blocks and fails; 399 items pass', () => {
    const list = (n: number): ChatBlock => ({
      kind: 'list',
      ordered: false,
      start: null,
      items: Array.from({ length: n }, () => [p])
    })
    expect(ChatBlocksSchema.safeParse([list(CHAT_BLOCKS_MAX - 1)]).success).toBe(true)
    expect(ChatBlocksSchema.safeParse([list(CHAT_BLOCKS_MAX)]).success).toBe(false)
  })
  it('quotes count too', () => {
    const q: ChatBlock = { kind: 'quote', blocks: Array.from({ length: 400 }, () => p) }
    expect(ChatBlocksSchema.safeParse([q]).success).toBe(false)
  })
})
