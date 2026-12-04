// Past-session helpers shared by the desktop dialog and the phone app (the phone imports only
// from src/shared/). PURE: no React, no store.

/** The board search's rules: trimmed, case-insensitive, anywhere in the NAME; blank hides nothing. */
export function filterPastByName<T extends { name: string }>(
  rows: readonly T[],
  query: string
): T[] {
  const q = query.trim().toLocaleLowerCase()
  // A copy, not `rows`: the input is readonly, so the return type (a mutable T[]) needs one.
  if (q.length === 0) return [...rows]
  return rows.filter((r) => r.name.toLocaleLowerCase().includes(q))
}

export function relativeEnded(endedAt: number, now: number): string {
  const s = Math.max(0, Math.floor((now - endedAt) / 1000))
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} d ago`
  return new Date(endedAt).toLocaleDateString()
}
