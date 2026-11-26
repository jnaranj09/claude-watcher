// A FAKE remote viewer: stands in for the paired phone's `view` frame until a real one exists
// (spec 2026-11-25 §4). Two callers only: the size-ownership unit tests, and the drive/e2e hook
// `CH.driveFakePhoneView` (`ipc/registerDriveIpc.ts`, drive and e2e profiles only). Nothing else may import
// it: the packaged default profile must reach it through no path (guard
// `tests/main/driveIpc.guard.test.ts`).
import type { Viewer } from '../hub/sessionHub'

/** The fake phone's device id. */
export const TEST_DEVICE_ID = 'test-phone'

/** The part of the hub this needs. */
export interface RemoteViewerHost {
  setRemoteViewer(viewer: Extract<Viewer, { kind: 'remote' }> | null): void
}

/** The fake phone views `terminalId` at `cols`×`rows`; a null `terminalId` takes it away. */
export function setTestRemoteViewer(
  hub: RemoteViewerHost,
  terminalId: string | null,
  cols: number,
  rows: number
): void {
  hub.setRemoteViewer(
    terminalId === null
      ? null
      : { kind: 'remote', deviceId: TEST_DEVICE_ID, terminalId, cols, rows }
  )
}
