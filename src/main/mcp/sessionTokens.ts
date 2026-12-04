// The bearer tokens of the app's MCP servers (spec 2026-10-19 goals, Decisions; the goals server's
// `goals/mcp/goalTokens.ts` is built on this). Each server keeps its own store.
//
// One token per session, minted by main at spawn and kept in memory only: a restart drops every
// token, and a resumed session gets a fresh one. The token says which session calls (the grant);
// the server's endpoint (`mcpEndpoint.ts`) resolves it on every request. Only a sha256 digest is
// kept, compared with `timingSafeEqual` (the shared helper, `net/requestGuards.ts`), over
// every live grant so the time does not say which one matched. Never logged.
import { randomBytes } from 'node:crypto'
import { bearerToken, digestBuffersEqual, sha256Digest } from '../net/requestGuards'

export interface SessionTokens<G extends { sessionId: string }> {
  /** A fresh token for `grant.sessionId`, replacing any token that session had. */
  mint(grant: G): string
  /** The grant a token carries, or null for any token that is not live. */
  resolve(token: string): G | null
  /** `/clear` gave the session a new id: its token now calls as `newSessionId`. */
  rebind(oldSessionId: string, newSessionId: string): void
  /** The session is gone: its token stops working. */
  revoke(sessionId: string): void
}

/** Re-exported: the MCP endpoints and the memory mod's routes read it from here. */
export { bearerToken }

export function createSessionTokens<G extends { sessionId: string }>(
  randomHex: () => string = () => randomBytes(32).toString('hex')
): SessionTokens<G> {
  const grants = new Map<string, { digest: Buffer; grant: G }>()

  return {
    mint(grant) {
      const token = randomHex()
      grants.set(grant.sessionId, { digest: sha256Digest(token), grant })
      return token
    },
    resolve(token) {
      const digest = sha256Digest(token)
      let found: G | null = null
      for (const entry of grants.values()) {
        if (digestBuffersEqual(digest, entry.digest)) found = entry.grant
      }
      return found
    },
    rebind(oldSessionId, newSessionId) {
      if (oldSessionId === newSessionId) return
      const entry = grants.get(oldSessionId)
      if (entry === undefined) return
      grants.delete(oldSessionId)
      grants.set(newSessionId, {
        digest: entry.digest,
        grant: { ...entry.grant, sessionId: newSessionId }
      })
    },
    revoke(sessionId) {
      grants.delete(sessionId)
    }
  }
}
