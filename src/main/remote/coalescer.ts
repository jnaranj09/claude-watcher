// The keyed coalescer (spec 2026-12-16 machine M5, D47): one per phone socket. Each key has its
// own window. Quiet → `note(key)` sends at once and opens the key's window; a note inside the
// window marks it; when the window ends a marked key sends ONCE more and the key is quiet again.
// A note on key A never changes key B. `dispose()` (the socket closed) clears every timer, and
// nothing is sent after it.
//
// One socket and one sender, so frames cannot reorder; a lost frame is covered by the phone's
// reconnect pull. Keys are opaque here: the caller keeps its key spaces apart.

export interface KeyedCoalescer {
  note(key: string): void
  dispose(): void
}

interface KeyWindow {
  timer: ReturnType<typeof setTimeout>
  marked: boolean
}

export function createKeyedCoalescer(
  windowMs: number,
  send: (key: string) => void
): KeyedCoalescer {
  const open = new Map<string, KeyWindow>()
  let disposed = false

  return {
    note(key) {
      if (disposed) return
      const current = open.get(key)
      if (current !== undefined) {
        current.marked = true
        return
      }
      const entry: KeyWindow = {
        marked: false,
        timer: setTimeout(() => {
          open.delete(key)
          if (entry.marked && !disposed) send(key)
        }, windowMs)
      }
      open.set(key, entry)
      send(key)
    },
    dispose() {
      disposed = true
      for (const entry of open.values()) clearTimeout(entry.timer)
      open.clear()
    }
  }
}
