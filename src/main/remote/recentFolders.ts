// The folders a phone may launch into besides a typed one (spec 2026-11-25 §8 `folders.recent`):
// the distinct project folders of the live and the archived sessions, newest first, at most 10.
// Pure: main hands in its own records (`index.ts`), nothing is read from the phone.

/** Most folders returned. */
export const RECENT_FOLDERS_MAX = 10

export interface FolderUse {
  folder: string
  /** Epoch millis the folder was last used by this record (launch or end); 0 when unknown. */
  at: number
}

export function recentFolders(
  live: readonly FolderUse[],
  archived: readonly FolderUse[]
): string[] {
  const latest = new Map<string, number>()
  for (const use of [...live, ...archived]) {
    if (use.folder === '') continue
    const seen = latest.get(use.folder)
    if (seen === undefined || use.at > seen) latest.set(use.folder, use.at)
  }
  return [...latest.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, RECENT_FOLDERS_MAX)
    .map(([folder]) => folder)
}
