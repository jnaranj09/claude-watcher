// What the sessions MCP server adds to a launch (spec 2026-12-21 scripted sessions, "MCP server"),
// built like the files server's part (`files/filesLaunch.ts` `filesSpawnExtras`).
//
// `sessionsSpawnExtras` runs inside every actual spawn (`claudeSpawnCommand`, called by
// `rawClaudeSpawn` in ipc/registerLaunchIpc.ts) with the `canSend` the launch service read off the
// durable override (ruling R12: first spawn, Reopen and resume alike). A launch with `canSend` gets,
// while the hook listener is ours (SEC-6: the server lives on it), its own bearer token, a
// `--mcp-config` file for `claude-watcher-sessions` and `send_to_session` pre-allowed. Any other
// spawn gets exactly the null pair.
//
// A sessions failure never fails a launch: a throw leaves no token or file of the session behind,
// logs `code=sessions_mcp_launch_failed` and gives the null pair. Logs carry `code=` only, never a
// path or a token.
import { grantMcpConfig, type McpConfigs } from '../goals/mcp/mcpConfigFile'
import type { SessionTokens } from '../mcp/sessionTokens'
import { SESSIONS_MCP_SERVER_NAME, SESSIONS_TOOLS, type SessionsGrant } from './sessionsTools'

const AREA = 'sessions'
const LOG_PREFIX = `[claude-watcher][${AREA}]`

/** What one spawn gets from the sessions server: both null, or both set. */
export interface SessionsSpawnExtras {
  mcpConfigPath: string | null
  allowedTools: string | null
}

/** claude names an MCP tool `mcp__<server>__<tool>`; pre-allowed, it stops on no permission
 *  prompt. Comma-joined in the one `--allowedTools` value (`pty/spawnExtras.ts`). */
const SESSIONS_ALLOWED = SESSIONS_TOOLS.map(
  (tool) => `mcp__${SESSIONS_MCP_SERVER_NAME}__${tool}`
).join(',')

export interface SessionsSpawnDeps {
  /** SEC-6: the sessions server is on the hook listener, so only while THIS process holds it. */
  hookListening: () => boolean
  tokens: Pick<SessionTokens<SessionsGrant>, 'mint' | 'revoke'>
  configs: Pick<McpConfigs, 'write' | 'remove'>
  /** The sessions server's URL on the hook listener (`SESSIONS_MCP_PATH`). */
  url: string
  /** Code-only log sink. */
  log: (line: string) => void
}

const none = (): SessionsSpawnExtras => ({ mcpConfigPath: null, allowedTools: null })

/**
 * The sessions part of ONE spawn of `sessionId`. `previousSessionId` is the id this terminal's last
 * spawn minted (a Reopen replaces it): its token and file go first, whether or not this spawn can
 * send. A throw leaves no token or file of `sessionId` behind and logs
 * `code=sessions_mcp_launch_failed`.
 */
export function sessionsSpawnExtras(
  deps: SessionsSpawnDeps,
  sessionId: string,
  previousSessionId: string | null,
  canSend: boolean
): SessionsSpawnExtras {
  try {
    if (previousSessionId !== null) {
      deps.tokens.revoke(previousSessionId)
      deps.configs.remove(previousSessionId)
    }
    if (!canSend) return none()
    // The hook port down is already on screen (`ServerHealthBanner`): no log per launch.
    if (!deps.hookListening()) return none()
    const path = grantMcpConfig(deps, AREA, { sessionId })
    if (path === null) return none()
    return { mcpConfigPath: path, allowedTools: SESSIONS_ALLOWED }
  } catch {
    deps.tokens.revoke(sessionId)
    deps.configs.remove(sessionId)
    deps.log(`${LOG_PREFIX} code=sessions_mcp_launch_failed`)
    return none()
  }
}

/** The app's `sessionsSpawnExtras` dep for the launch path (`ClaudeSpawnDeps`): each spawn's
 *  `canSend` reaches `sessionsSpawnExtras` as it is. `index.ts` builds it once with the sessions
 *  server's tokens and configs. */
export function sessionsSpawnLink(
  deps: SessionsSpawnDeps
): (sessionId: string, previousSessionId: string | null, canSend: boolean) => SessionsSpawnExtras {
  return (sessionId, previousSessionId, canSend) =>
    sessionsSpawnExtras(deps, sessionId, previousSessionId, canSend)
}
