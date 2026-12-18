// The lexed-blocks cache (spec 2026-12-16 "Main", `chatAdapter/`, E6, E7): one LRU for every session
// together, keyed by item id (a transcript line never changes, so a lexed line stays valid). The
// least recently used entry goes first. Holds the lexed blocks (so their text), never `raw`.
import { CHAT_LEX_CACHE_MAX, type ChatBlock } from '../../../shared/remote/chat'
import { createLru } from '../lru'

/** What lexing one answer gave: its blocks, and whether they show less than the whole text. */
export interface LexResult {
  blocks: ChatBlock[]
  blocksCut: boolean
}

export interface LexCache {
  get(id: string): LexResult | undefined
  set(id: string, value: LexResult): void
  size(): number
}

export function createLexCache(max = CHAT_LEX_CACHE_MAX): LexCache {
  const entries = createLru<string, LexResult>(max)
  return { get: entries.get, set: entries.set, size: entries.size }
}
