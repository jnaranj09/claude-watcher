// The drive- and e2e-profile-only IPC (`.claude/rules/run-app.md`). A drive or e2e run has no phone,
// so this lets it fake one: `CH.driveFakePhoneView` sets or clears a fake remote viewer of a terminal and the size
// handoff (spec 2026-11-25 §4) can be seen in the real window.
//
// Like the smoke channels (`smoke/smokeIpc.ts`, SEC-8) it exists ONLY in those profiles: any other
// profile (default, dev) registers nothing, so a page in the packaged default profile has no listener to reach.
// The check is the first statement, before any `ipc.` call, and `index.ts` passes `PROFILE.name`.
// Guard: `tests/main/driveIpc.guard.test.ts`.
import { CH } from '../../shared/ipc/contract'
import { DriveFakePhoneViewSchema } from '../../shared/schemas/terminal'
import type { SessionHub } from '../hub/sessionHub'
import { setTestRemoteViewer } from '../pty/testRemoteViewer'
import type { ProfileName } from '../profile'
import type { TrustedIpc } from './trustedIpc'

export interface DriveIpcDeps {
  ipc: TrustedIpc
  /** The session hub; null in smoke mode (no engine there). */
  getHub: () => SessionHub | null
}

export function registerDriveIpc(profile: ProfileName, deps: DriveIpcDeps): void {
  if (profile !== 'drive' && profile !== 'e2e') return
  // UNTRUSTED arg → parse-and-throw-typed, like every renderer invoke.
  deps.ipc.handle(CH.driveFakePhoneView, (_event, raw: unknown) => {
    const { terminalId, cols, rows } = DriveFakePhoneViewSchema.parse(raw)
    const hub = deps.getHub()
    if (hub === null) throw new Error('hub not initialized')
    setTestRemoteViewer(hub, terminalId, cols, rows)
  })
}
