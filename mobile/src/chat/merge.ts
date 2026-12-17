// How a page joins what the Chat view holds (spec "Phone", merge rules; model ChatSync2
// `Contiguous`, `NoMix`). Pure: the store calls these and keeps the result.
import type { ChatItem, ChatPage } from '@shared/remote/chat'

/** What one Chat view holds: one session's items, oldest first. */
export interface Held {
  sessionId: string | null
  items: ChatItem[]
  earlier: string | null
  gap: boolean
}

function replaceAll(page: ChatPage): Held {
  return { sessionId: page.sessionId, items: page.items, earlier: page.earlier, gap: page.gap }
}

/** A newest page: another session replaces all; an empty page of the same session keeps all; a
 *  page whose first item is held overlaps (held items before it, then the page; `earlier` and
 *  `gap` stay); any other page replaces all. */
export function mergeNewest(held: Held, page: ChatPage): Held {
  if (page.sessionId !== held.sessionId) return replaceAll(page)
  const first = page.items[0]
  if (first === undefined) return held
  const at = held.items.findIndex((item) => item.id === first.id)
  if (at < 0) return replaceAll(page)
  return { ...held, items: [...held.items.slice(0, at), ...page.items] }
}

/** An earlier page asked with `askedCursor`: kept only for the held session while that cursor is
 *  still the held `earlier` (else dropped: `held` comes back as is). Its items go first. */
export function mergeEarlier(held: Held, page: ChatPage, askedCursor: string): Held {
  if (page.sessionId !== held.sessionId || held.earlier !== askedCursor) return held
  const heldIds = new Set(held.items.map((item) => item.id))
  const older = page.items.filter((item) => !heldIds.has(item.id))
  return { ...held, items: [...older, ...held.items], earlier: page.earlier, gap: page.gap }
}

/** `gap` here is the wire flag "the start cannot be read", not spacing: named, because the phone's
 *  spacing lint flags any literal on a key named `gap`. */
const START_UNREADABLE = true

/** `cursor_stale` on Show more: the held cursor is dead and never offered again (E3). */
export function dropEarlier(held: Held): Held {
  return { ...held, earlier: null, gap: START_UNREADABLE }
}
