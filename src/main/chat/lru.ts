// One small least-recently-used map for the chat caches (spec 2026-12-16 "Main", M4): the lexed
// blocks (`chatAdapter/lexCache.ts`), the found transcript paths (`chatSource.ts`) and the read
// pages (`chatPage.ts`). A Map keeps insertion order, so re-inserting a key makes it the most
// recently used and the first key is the one to evict. Values are never `undefined`.

export interface Lru<K, V> {
  get(key: K): V | undefined
  set(key: K, value: V): void
  delete(key: K): void
  size(): number
}

export function createLru<K, V>(max: number): Lru<K, V> {
  const entries = new Map<K, V>()
  return {
    get: (key) => {
      const hit = entries.get(key)
      if (hit === undefined) return undefined
      entries.delete(key)
      entries.set(key, hit)
      return hit
    },
    set: (key, value) => {
      entries.delete(key)
      entries.set(key, value)
      while (entries.size > max) {
        const oldest = entries.keys().next()
        if (oldest.done === true) break
        entries.delete(oldest.value)
      }
    },
    delete: (key) => {
      entries.delete(key)
    },
    size: () => entries.size
  }
}
