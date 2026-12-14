// The phone's tag write binding (`ApiContext.tagToggle`): `live` runs the live-card write on the
// hub, `past` runs the ended-record write on the Past store, both through the one tag write in main
// (`tagToggle.ts`). Each dependency is read at call time, so a hub or store made after the context
// is built is still the one used. No hub (SMOKE) has no live session. Nothing here logs.
import type { ApiContext } from '../api/registry'
import type { SessionHub } from '../hub/sessionHub'
import type { PastSessionsStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import { toggleLiveTag, togglePastTag } from './tagToggle'

export interface TagToggleDeps {
  hub: () => Pick<SessionHub, 'sessionOf' | 'setTagsLaunched'> | null
  pastSessions: () => Pick<PastSessionsStore, 'get' | 'setTags'>
  tags: () => Pick<TagsStore, 'get'>
}

export function buildTagToggle(deps: TagToggleDeps): ApiContext['tagToggle'] {
  return {
    live: (req) => {
      const hub = deps.hub()
      return hub === null
        ? { ok: false, code: 'session_not_found' }
        : toggleLiveTag({ hub, tags: deps.tags() }, req)
    },
    past: (req) => togglePastTag({ pastSessions: deps.pastSessions(), tags: deps.tags() }, req)
  }
}
