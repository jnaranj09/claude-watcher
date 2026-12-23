// The share screen's flow (spec 2026-11-27-file-transfer "Share flow (E)"). Another app shares one
// or more files; native copies them into `cache/shared/` and `takeShares` routes to the share
// screen. The screen lists the desktop's sessions grouped as the session list groups them, and
// `Upload to <session>` puts each file into that terminal's compose box (uploading it there) and
// opens the terminal in Terminal mode (Chat covers the box): the path waits there until the owner
// taps Send. Each copy is dropped once
// its upload ends (`startUploads`); leaving the share screen any other way (✕, back, an alert's tap)
// drops the share and its copies (`watchShareRoute`).
import type { RemoteSession } from '@shared/remote/protocol'
import type { UploadResult } from '../connection/files'
import type { FilesNative, SharedFile } from '../connection/filesNative'
import type { ConnectionState } from '../connection/state'
import { selectColumn } from './boardStore'
import { releasePicked, startUploads, type PickedFile } from './composeModel'
import { useNavStore } from './navStore'
import { columnLabel, COLUMN_ORDER, type ColumnKey } from './sessionModel'

export interface ShareGroup {
  key: ColumnKey
  /** The session list's own heading word (`Needs you`, `Working`, `Idle`). */
  label: string
  sessions: RemoteSession[]
}

/** Disconnected: the connection notice and no list (a status is never shown as live). */
export type ShareView = { kind: 'notice' } | { kind: 'list'; groups: ShareGroup[] }

/** The sessions of every workspace, grouped by column in board order; an empty group is left out. */
export function shareView(
  state: ConnectionState,
  sessions: Record<string, RemoteSession>
): ShareView {
  if (state !== 'connected') return { kind: 'notice' }
  return {
    kind: 'list',
    groups: COLUMN_ORDER.map((key) => ({
      key,
      label: columnLabel(key),
      sessions: selectColumn(sessions, key, null)
    })).filter((g) => g.sessions.length > 0)
  }
}

type Upload = (
  f: PickedFile,
  terminalId: string,
  onProgress: (sent: number, total: number) => void,
  signal: AbortSignal
) => Promise<UploadResult>

/**
 * `Upload to <session>`: each file goes into that terminal's compose box and uploads (`upload` is
 * `uploadFile`; tests pass a fake), then the terminal opens in Terminal mode. Resolves when every upload has ended.
 */
export function uploadShared(
  terminalId: string,
  files: SharedFile[],
  upload: Upload
): Promise<void> {
  const done = startUploads(
    terminalId,
    files.map((f) => ({ uri: f.uri, name: f.name, size: f.size })),
    upload
  )
  // The copies now belong to their uploads: leaving the share screen here releases none.
  handingOver = true
  try {
    useNavStore.getState().setMode(terminalId, 'terminal')
    useNavStore.getState().open(terminalId)
  } finally {
    handingOver = false
  }
  return done
}

/** True only while `uploadShared` leaves the share screen. */
let handingOver = false

/** Back or ✕: the share is dropped (its copies with it, `watchShareRoute`) and the list shows. */
export function cancelShare(): void {
  useNavStore.getState().back()
}

/**
 * Releases the shared files' cache copies whenever the route leaves the share screen without an
 * upload (✕, back, an alert's tap that opens a terminal). Set once by `App.tsx`; returns its stop.
 */
export function watchShareRoute(): () => void {
  return useNavStore.subscribe((next, prev) => {
    if (prev.route.name !== 'share' || next.route.name === 'share' || handingOver) return
    for (const f of prev.route.files) releasePicked(f.uri)
  })
}

/** The take in flight, and whether another was asked for meanwhile. */
let taking: Promise<void> | null = null
let takeAgain = false

/**
 * Takes the pending share intent's files (on start and each time the app is back in the
 * foreground) and shows the share screen when there are any. One take at a time: a call during a
 * take runs one more take after it (a share may have arrived meanwhile) and resolves with it.
 */
export function takeShares(native: FilesNative | null): Promise<void> {
  if (native === null) return Promise.resolve()
  if (taking !== null) {
    takeAgain = true
    return taking
  }
  const run = async (): Promise<void> => {
    do {
      takeAgain = false
      const files = await native.takeSharedFiles().catch((): SharedFile[] => {
        console.warn('[files] code=share_take_failed')
        return []
      })
      if (files.length > 0) useNavStore.getState().share(files)
    } while (takeAgain)
  }
  taking = run().finally(() => {
    taking = null
  })
  return taking
}
