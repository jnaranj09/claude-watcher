// The change event of a persisted store: the listener set, `emit` after a write committed, and the
// unsubscribe. A listener that throws is contained (the write already counts as done and the
// others still run); only a code is logged, never the error message (it may carry operator text).
// `OfferStore` (`files/offerStore.ts`) keeps its own and has no such guard.

export interface ChangeEmitter {
  /** Subscribe; returns the unsubscribe. */
  onChange(listener: () => void): () => void
  /** Call every listener, one by one. Never throws. */
  emit(): void
}

/** `logLine` receives `code=store_listener_threw store=<storeName>` and adds the store's prefix. */
export function createChangeEmitter(
  storeName: 'tags' | 'past_sessions',
  logLine: (line: string) => void
): ChangeEmitter {
  const listeners = new Set<() => void>()
  return {
    onChange(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit() {
      for (const listener of [...listeners]) {
        try {
          listener()
        } catch {
          logLine(`code=store_listener_threw store=${storeName}`)
        }
      }
    }
  }
}
