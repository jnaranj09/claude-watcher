// The MCP bearer tokens of sessions started from goal tasks (spec 2026-10-19 goals, Decisions).
//
// Built on the app's session token store (`mcp/sessionTokens.ts`: one token per launch, memory
// only, a sha256 digest compared with `timingSafeEqual`, never logged). The grant says which
// session calls and in which mode; the goals endpoint (`mcp/mcpEndpoint.ts`) resolves it on every
// request. A worker grant holds only the session id: its rights are read from the links and the
// card's workspace at each call (`goalAuthority.ts`), never kept on the grant. On top of the store
// it remembers, for the whole run, which sessions were pre-allowed `mark_task_done` (the spawn
// says so with `noteMarkDone`; a mint alone does not).
import { createSessionTokens, type SessionTokens } from '../../mcp/sessionTokens'

export type Grant =
  | { sessionId: string; mode: 'worker' }
  | { sessionId: string; workspaceId: string; mode: 'planner'; goalId: string }

export interface GoalTokens extends SessionTokens<Grant> {
  /** Record that this session runs `mark_task_done` without asking, for the whole run. */
  noteMarkDone(sessionId: string): void
  /** Whether this session was pre-allowed `mark_task_done` in this run, revoked or not: a resume
   *  of it in the same run gets the pre-allow again. */
  markDoneFor(sessionId: string): boolean
}

export function createGoalTokens(randomHex?: () => string): GoalTokens {
  const tokens = createSessionTokens<Grant>(randomHex)
  // Kept for the whole run (memory only) ON PURPOSE: it outlives `revoke` so the archive and the
  // live record can still ask "could this session mark tasks done?" after the token is dropped.
  const markDone = new Set<string>()

  return {
    mint: (grant) => tokens.mint(grant),
    noteMarkDone(sessionId) {
      markDone.add(sessionId)
    },
    resolve: (token) => tokens.resolve(token),
    rebind(oldSessionId, newSessionId) {
      tokens.rebind(oldSessionId, newSessionId)
      if (oldSessionId === newSessionId) return
      if (markDone.delete(oldSessionId)) markDone.add(newSessionId)
    },
    revoke: (sessionId) => tokens.revoke(sessionId),
    markDoneFor(sessionId) {
      return markDone.has(sessionId)
    }
  }
}
