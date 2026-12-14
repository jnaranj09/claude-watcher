// The desktop's two tag write handlers (`session:tag`, `past-sessions:tag`), kept out of the
// registrars so they are unit-testable in node. Each parses `TagToggleSchema` ONCE at this
// boundary (a whole-set body or an extra key fails the parse: a bug, so the Zod error is rethrown
// as is) and runs the one tag write in main (`tags/tagToggle.ts`). A refusal is thrown as an
// Error whose message is exactly its code, for the renderer's copy map. Nothing here logs.
import type { SessionHub } from '../hub/sessionHub'
import type { PastSessionsStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import { togglePastTag, toggleLiveTag } from '../tags/tagToggle'
import type { PastSession } from '../../shared/schemas/pastSession'
import { TagToggleSchema } from '../../shared/schemas/tag'

/** `session:tag`: one tag on a live card. Answers the card's tags after the write; the card
 *  itself reaches the board as the usual `session.updated` delta, shipped before this answers. With
 *  no hub (before app-ready, or under SMOKE) there is no live session: `session_not_found`. */
export function handleSessionTag(
  raw: unknown,
  deps: {
    hub: Pick<SessionHub, 'sessionOf' | 'setTagsLaunched'> | null
    tags: Pick<TagsStore, 'get'>
  }
): { tagIds: string[] } {
  const req = TagToggleSchema.parse(raw)
  if (deps.hub === null) throw new Error('session_not_found')
  const result = toggleLiveTag({ hub: deps.hub, tags: deps.tags }, req)
  if (!result.ok) throw new Error(result.code)
  return { tagIds: result.tagIds }
}

/** `past-sessions:tag`: one tag on an ended record. Answers the whole list after the write, so
 *  the renderer hydrates from it before the click's pending entry settles. */
export function handlePastSessionTag(
  raw: unknown,
  deps: {
    pastSessions: Pick<PastSessionsStore, 'get' | 'setTags' | 'list'>
    tags: Pick<TagsStore, 'get'>
  }
): PastSession[] {
  const req = TagToggleSchema.parse(raw)
  const result = togglePastTag(deps, req)
  if (!result.ok) throw new Error(result.code)
  return deps.pastSessions.list()
}
