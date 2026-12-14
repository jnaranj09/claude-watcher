// What the files feature adds to a launch (spec 2026-11-27 file transfer §1 and §2), built like
// memory's part (`memory/memoryLaunch.ts` `memorySpawnExtras`).
//
// `filesSpawnExtras` runs inside every actual spawn (`claudeSpawnCommand`, called by
// `rawClaudeSpawn` in ipc/registerLaunchIpc.ts). While the phone remote feature is on (the remote
// store's switch, paired or not), the session gets the uploads folder as an extra folder, so
// claude reads an upload without a permission prompt. `claudeSpawnCommand` puts it in the
// session's hook settings file (`permissions.additionalDirectories`), or on `--add-dir` when there
// is no such file: claude asks its trust question for an `--add-dir` folder at every launch. While the hook listener is ours too (SEC-6:
// the files server lives on it), it also gets its own bearer token, a `--mcp-config` file for
// `claude-watcher-files` and `send_to_phone` pre-allowed. The tool is given whether or not a phone
// is paired: spawn extras are fixed at launch, so the tool checks the pairing when it is called.
//
// A files failure never fails a launch. A throw in the token and config part leaves no token or
// file of the session behind, logs `code=files_launch_failed` and gives no config and no tool, but
// keeps the uploads folder: it follows the feature alone, not the MCP part. Logs carry
// `code=` only, never a path or a token.
import { grantMcpConfig, type McpConfigs } from '../goals/mcp/mcpConfigFile'
import type { SessionTokens } from '../mcp/sessionTokens'
import { FILES_MCP_SERVER_NAME, FILES_TOOLS, type FilesGrant } from './filesTools'

const AREA = 'files'
const LOG_PREFIX = `[claude-watcher][${AREA}]`

/** What one spawn gets from the files feature. `NO_FILES_EXTRAS` = nothing. */
export interface FilesSpawnExtras {
  mcpConfigPath: string | null
  allowedTools: string | null
  /** The extra folders: `[<userData>/uploads]` while the feature is on, else none. */
  addDirs: string[]
}

/** Frozen, `addDirs` included: one write can never add a root to a later launch. Every off branch
 *  of `filesSpawnExtras` returns a fresh copy, so a caller may still write to it. */
export const NO_FILES_EXTRAS: Readonly<
  Omit<FilesSpawnExtras, 'addDirs'> & { addDirs: readonly string[] }
> = Object.freeze({ mcpConfigPath: null, allowedTools: null, addDirs: Object.freeze([]) })

/** claude names an MCP tool `mcp__<server>__<tool>`; pre-allowed, it stops on no permission
 *  prompt. Comma-joined in the one `--allowedTools` value (`pty/spawnExtras.ts`). */
const FILES_ALLOWED = FILES_TOOLS.map((tool) => `mcp__${FILES_MCP_SERVER_NAME}__${tool}`).join(',')

export interface FilesSpawnDeps {
  /** The phone remote feature's stored switch, read live at each spawn. */
  enabled: () => boolean
  /** SEC-6: the files server is on the hook listener, so only while THIS process holds it. */
  hookListening: () => boolean
  tokens: Pick<SessionTokens<FilesGrant>, 'mint' | 'revoke'>
  configs: Pick<McpConfigs, 'write' | 'remove'>
  /** The files server's URL on the hook listener (`FILES_MCP_PATH`). */
  url: string
  /** `<userData>/uploads`, the one extra folder every session shares. */
  uploadsRoot: () => string
  /** Code-only log sink. */
  log: (line: string) => void
}

function withoutTool(addDirs: string[]): FilesSpawnExtras {
  return { mcpConfigPath: null, allowedTools: null, addDirs }
}

/**
 * The files part of ONE spawn of `sessionId`. `previousSessionId` is the id this terminal's last
 * spawn minted (a Reopen replaces it): its token and file go first, whether or not the feature is
 * still on. A throw reading the switch or the root gives nothing; a throw after that keeps the
 * root, and leaves no token or file of `sessionId` behind. Either logs `code=files_launch_failed`.
 */
export function filesSpawnExtras(
  deps: FilesSpawnDeps,
  sessionId: string,
  previousSessionId: string | null
): FilesSpawnExtras {
  let addDirs: string[] = []
  try {
    if (previousSessionId !== null) {
      deps.tokens.revoke(previousSessionId)
      deps.configs.remove(previousSessionId)
    }
    if (!deps.enabled()) return withoutTool([])
    addDirs = [deps.uploadsRoot()]
    // The hook port down is already on screen (`ServerHealthBanner`): no log per launch.
    if (!deps.hookListening()) return withoutTool(addDirs)
    const path = grantMcpConfig(deps, AREA, { sessionId })
    if (path === null) return withoutTool(addDirs)
    return { mcpConfigPath: path, allowedTools: FILES_ALLOWED, addDirs }
  } catch {
    deps.tokens.revoke(sessionId)
    deps.configs.remove(sessionId)
    deps.log(`${LOG_PREFIX} code=files_launch_failed`)
    return withoutTool(addDirs)
  }
}
