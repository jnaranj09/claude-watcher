// The sessions MCP server (spec 2026-12-21 scripted sessions, "MCP server"): `send_to_session`
// (`sessionsTools.ts`), served at `SESSIONS_MCP_PATH` (`/mcp/sessions`) on the hook listener
// (SEC-6), built like the files server (`files/filesMcp.ts`).
//
// Its tokens are its own (`createSessionTokens`, memory only), minted only for a `Can send to
// sessions` launch (`sessionsLaunch.ts`), so a sessions bearer opens nothing on `/mcp/goals`,
// `/mcp/memory` or `/mcp/files`, and theirs nothing here. Its config files share the goals server's
// `<userData>/mcp/` folder, and the goals instance's one start sweep clears them, so this instance
// has no `clearStale` (a second sweep could only delete live files).
//
// The tool calls the ONE guarded send core through main's adapter (`sendWiring.ts`), handed in
// here; every lookup it makes is read when the tool is called.
import type { StorageProblemCode } from '../../shared/schemas/storageHealth'
import { createMcpConfigs, type McpConfigs } from '../goals/mcp/mcpConfigFile'
import { createMcpEndpoint, type AnyMcpEndpoint } from '../mcp/mcpEndpoint'
import { createSessionTokens, type SessionTokens } from '../mcp/sessionTokens'
import type { SendToSession } from './guardedSend'
import { SESSIONS_MCP_SERVER_NAME, createSessionsTools, type SessionsGrant } from './sessionsTools'

const AREA = 'sessions'

export interface SessionsMcp {
  tokens: SessionTokens<SessionsGrant>
  /** No `clearStale`: the goals instance's start sweep clears this server's files too. */
  configs: Pick<McpConfigs, 'write' | 'rebind' | 'remove'>
  /** Its `handle` answers once the send settles. */
  endpoint: AnyMcpEndpoint<SessionsGrant>
}

export function createSessionsMcp(deps: {
  /** `app.getPath('userData')`, read when a file is written; configs go in its `mcp/` folder. */
  dir: () => string
  /** A storage health reporter: a refused config write shows in `StorageNotice`. */
  report: (code: StorageProblemCode) => void
  /** The one core's adapter (`sendWiring.ts`). */
  sendToSession: SendToSession
  /** Code-only log sink. */
  log: (line: string) => void
}): SessionsMcp {
  const tokens = createSessionTokens<SessionsGrant>()
  const files = createMcpConfigs({
    dir: deps.dir,
    serverName: SESSIONS_MCP_SERVER_NAME,
    area: AREA,
    log: deps.log,
    report: deps.report
  })
  return {
    tokens,
    configs: { write: files.write, rebind: files.rebind, remove: files.remove },
    endpoint: createMcpEndpoint({
      tokens,
      tools: createSessionsTools({ sendToSession: deps.sendToSession }),
      serverName: SESSIONS_MCP_SERVER_NAME,
      area: AREA,
      log: deps.log
    })
  }
}
