// The desktop's tag list as the last `tags` frame left it (spec 2026-12-10, "Phone"). `null` until
// a frame arrives and again whenever a socket starts connecting (`boardBinding.ts`): a stale list
// is never drawn as live. `apply` parses its input again (I12): `frames.ts` already parses every
// frame with `MainFrameSchema`, so in the app this guards direct callers (and tests), not production
// frames. A list that fails keeps the last good one and logs the code only: tag names are operator text.
import { create } from 'zustand'
import { z } from 'zod'
import { TAGS_FRAME_MAX } from '@shared/remote/protocol'
import { TagSchema, type Tag } from '@shared/schemas/tag'
import { tagsInDrawOrder } from '@shared/tags/tagScope'

/** The `tags` part of the v5 `tags` frame: the same element schema and cap `MainFrameSchema` uses. */
const TagsListSchema = z.array(TagSchema).max(TAGS_FRAME_MAX)

interface TagsState {
  tags: Tag[] | null
  apply(raw: unknown): void
  clear(): void
}

export const useTagsStore = create<TagsState>((set) => ({
  tags: null,
  apply: (raw) => {
    const parsed = TagsListSchema.safeParse(raw)
    if (!parsed.success) {
      // Not reached by production frames (`frames.ts` parsed them); direct callers and tests only.
      console.warn('[claude-watcher][tags] code=tags_frame_invalid')
      return
    }
    set({ tags: parsed.data })
  },
  clear: () => set({ tags: null })
}))

/** The tags a card in `workspaceId` may show or be offered: global first, then its own. */
export function selectVisibleTags(tags: Tag[] | null, workspaceId: string): Tag[] {
  return tags === null ? [] : tagsInDrawOrder(tags, workspaceId)
}

/** The chips of one card: visible tags whose id is in `tagIds`, in draw order. An id the list does
 *  not hold, or one out of the workspace's scope, draws nothing. */
export function selectChipTags(
  tags: Tag[] | null,
  workspaceId: string,
  tagIds: readonly string[]
): Tag[] {
  return selectVisibleTags(tags, workspaceId).filter((t) => tagIds.includes(t.id))
}
