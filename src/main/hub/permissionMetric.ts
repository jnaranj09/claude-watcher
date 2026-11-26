// The success metric's first log line (spec 2026-11-25 §1 "The metric's log lines", Goal 1):
// `[claude-watcher][hooks] code=permission_requested session=<id> ts=<ISO>` on the first delta that
// moves a session INTO NeedsPermission. A later delta that keeps it there (the Notification that
// follows a PermissionRequest 6 s later) logs nothing; leaving and coming back logs again. Its
// pair, `code=permission_answered_key`, is logged by the engine's `keyLaunched`.
//
// Pure apart from the injected log and clock; the session id is an opaque UUID, never a value.
import type { ReducerWatchEventsPayload } from '../../shared/ipc/contract'

export interface PermissionMetric {
  onDelta(delta: ReducerWatchEventsPayload): void
  /** `/clear` moved the card from `oldId` to `newId`: a wait still open under the old id stays
   *  open under the new one, so the new id's first NeedsPermission delta logs nothing. */
  rebind(oldId: string, newId: string): void
}

export function createPermissionMetric(
  log: (line: string) => void,
  now: () => number = Date.now
): PermissionMetric {
  /** Sessions in NeedsPermission now, as the deltas seen so far tell it. */
  const waiting = new Set<string>()
  return {
    onDelta: ({ event }) => {
      if (event.type === 'attention.raised') return
      const inside = event.type === 'session.updated' && event.status === 'NeedsPermission'
      if (!inside) {
        waiting.delete(event.id)
        return
      }
      if (waiting.has(event.id)) return
      waiting.add(event.id)
      log(
        `[claude-watcher][hooks] code=permission_requested session=${event.id} ts=${new Date(now()).toISOString()}`
      )
    },
    rebind: (oldId, newId) => {
      if (waiting.has(oldId)) waiting.add(newId)
    }
  }
}
