// The lexed-blocks cache (spec 2026-12-16 "Main", `chatAdapter/`, E6, E7): one LRU for every session
// together, keyed by item id (a transcript line never changes, so a lexed line stays valid). The
// least recently used entry goes first. Holds blocks only, never the item's text.
import { CHAT_LEX_CACHE_MAX, type ChatBlock } from '../../../shared/remote/chat'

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
  const entries = new Map<string, LexResult>()
  return {
    get: (id) => {
      const hit = entries.get(id)
      if (hit === undefined) return undefined
      // A Map keeps insertion order: re-inserting makes this the most recently used.
      entries.delete(id)
      entries.set(id, hit)
      return hit
    },
    set: (id, value) => {
      entries.delete(id)
      entries.set(id, value)
      while (entries.size > max) {
        const oldest = entries.keys().next()
        if (oldest.done === true) break
        entries.delete(oldest.value)
      }
    },
    size: () => entries.size
  }
}
