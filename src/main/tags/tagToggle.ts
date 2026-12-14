// The one tag write in main: one tag turned on or off on one session, live (the hub) or past (the
// store). Synchronous on purpose: the read and the write share one tick, so two writes of two
// different tags on one session never lose each other (spec M3). Nothing here logs.
import type { SessionHub } from '../hub/sessionHub'
import type { PastSessionsStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import { checkTagAttachable } from '../persistence/tagsIpc'
import { STORE_WRITE_FAILED } from '../../shared/schemas/storageHealth'
import type { TagToggle, TagWriteRefusal } from '../../shared/schemas/tag'
import { applyTagToggle } from '../../shared/tags/tagScope'

/** The refusal codes live in `schemas/tag.ts`; named here too for this module's callers. */
export type { TagWriteRefusal }

export type TagToggleResult = { ok: true; tagIds: string[] } | { ok: false; code: TagWriteRefusal }

/** A live card: read its set, flip the one tag, write. Only a tag turned ON is checked. */
export function toggleLiveTag(
  deps: { hub: Pick<SessionHub, 'sessionOf' | 'setTagsLaunched'>; tags: Pick<TagsStore, 'get'> },
  req: TagToggle
): TagToggleResult {
  const session = deps.hub.sessionOf(req.id)
  if (session === undefined) return { ok: false, code: 'session_not_found' }
  const next = applyTagToggle(session.tagIds, req.tagId, req.on)
  if (next === session.tagIds) return { ok: true, tagIds: [...next] }
  if (req.on) {
    const refusal = checkTagAttachable(deps.tags, req.tagId, session.workspaceId)
    if (refusal !== null) return { ok: false, code: refusal }
  }
  deps.hub.setTagsLaunched(req.id, next)
  return { ok: true, tagIds: [...next] }
}

/** An ended record: same order as the live card. A disk that refuses the write leaves it as it was. */
export function togglePastTag(
  deps: {
    pastSessions: Pick<PastSessionsStore, 'get' | 'setTags'>
    tags: Pick<TagsStore, 'get'>
  },
  req: TagToggle
): TagToggleResult {
  const record = deps.pastSessions.get(req.id)
  if (record === null || record === undefined) return { ok: false, code: 'session_not_found' }
  if (record.live === true) return { ok: false, code: 'already_open' }
  const next = applyTagToggle(record.tagIds, req.tagId, req.on)
  if (next === record.tagIds) return { ok: true, tagIds: [...next] }
  if (req.on) {
    const refusal = checkTagAttachable(deps.tags, req.tagId, record.workspaceId)
    if (refusal !== null) return { ok: false, code: refusal }
  }
  try {
    deps.pastSessions.setTags(req.id, next)
  } catch (error) {
    if (error instanceof Error && error.message === STORE_WRITE_FAILED) {
      return { ok: false, code: 'store_write_failed' }
    }
    throw error
  }
  return { ok: true, tagIds: [...next] }
}
