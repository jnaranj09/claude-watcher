// A renderer's request about a session is answered from the board (the SessionHub's; callers pass
// it as a one-entry map, `hubBoard` in hub/sessionHub.ts — this signature predates the hub, when
// there was one board per window). This is that lookup: the session's workspace while it is a
// live card there, else undefined (ended, unknown, or no board in smoke mode). Used by
// `session:set-tags` and `goals:link-task`.
import type { LaunchBoardSeam } from '../hub/sessionEngine'

export function boardWorkspaceOf<Sender>(
  seams: ReadonlyMap<Sender, Pick<LaunchBoardSeam, 'workspaceOf'>>,
  sender: Sender
): (sessionId: string) => string | undefined {
  return (sessionId) => seams.get(sender)?.workspaceOf(sessionId)
}
