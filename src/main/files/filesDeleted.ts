// Deleted sessions' uploads go with them (spec 2026-11-27 file transfer): a card that is archived
// keeps its uploads folder, a delete (a card, a past record, a workspace cascade, the cap) removes
// it. A seam like memory's `markSessionsDeletedInMemory`, so the pairing is tested.
import type { UploadStore } from './types'

const LOG_PREFIX = '[claude-watcher][files]'

/** Removes the upload folders of these deleted sessions. A null store (SMOKE, or before app-ready
 *  builds it) or no ids is a no-op; never throws, logs `code=files_forget_failed` only. */
export function markSessionsDeletedInFiles(
  uploads: () => Pick<UploadStore, 'removeSessions'> | null,
  ids: readonly string[],
  log: (line: string) => void
): void {
  if (ids.length === 0) return
  try {
    uploads()?.removeSessions(ids)
  } catch {
    log(`${LOG_PREFIX} code=files_forget_failed`)
  }
}
