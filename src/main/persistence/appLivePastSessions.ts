// The app's live past-session records (`livePastSessions.ts`), wired to the two launch facts a
// crash must not lose: `tasksMarkDone` from the goals tokens, and `canSend` from the launch
// override (`LaunchService.canSendFor`, the durable truth: a sessions token exists only while the
// hook port is ours, so it cannot stand for the flag). Out of `index.ts` so a test proves a
// crash-then-Resume of a launch that could send keeps `send_to_session`.
import type { GoalTokens } from '../goals/mcp/goalTokens'
import type { LaunchService } from '../pty/launchSession'
import {
  createLivePastSessions,
  type LivePastSessions,
  type LivePastSessionsSeam
} from './livePastSessions'

export function createAppLivePastSessions(deps: {
  /** Null until app-ready builds the store. */
  store: () => LivePastSessionsSeam | null
  now: () => number
  /** Read at each record (the goals tokens are built later in the app's start). */
  goalTokens: () => Pick<GoalTokens, 'markDoneFor'>
  /** Null until the launch IPC builds the service: then no session can send. */
  launchService: () => Pick<LaunchService, 'canSendFor'> | null
}): LivePastSessions {
  return createLivePastSessions({
    store: deps.store,
    now: deps.now,
    couldMarkDone: (id) => deps.goalTokens().markDoneFor(id),
    couldSend: (id) => deps.launchService()?.canSendFor(id) === true
  })
}
