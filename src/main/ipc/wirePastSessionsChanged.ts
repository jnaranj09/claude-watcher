// The desktop push of a Past sessions change (spec 2026-12-10 "Main"): every change to the listed
// records (a phone tag edit included) calls `send` once, so an open Past page lists again. Not
// coalesced: the desktop reload is one local IPC call. Returns the unsubscribe.
import type { PastSessionsStore } from '../persistence/pastSessions'

export function wirePastSessionsChanged(
  store: Pick<PastSessionsStore, 'onChange'>,
  send: () => void
): () => void {
  return store.onChange(send)
}
