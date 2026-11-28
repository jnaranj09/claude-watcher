// The files MCP server (spec 2026-11-27 file transfer §2): `send_to_phone` (`filesTools.ts`),
// served at `FILES_MCP_PATH` (`/mcp/files`) on the hook listener (SEC-6), built like the memory
// server (`memory/memoryLaunch.ts` `createMemoryMcp`).
//
// Its tokens are its own (`createSessionTokens`, memory only), so a files bearer opens nothing on
// `/mcp/goals` or `/mcp/memory`, and theirs nothing here. Its config files share the goals server's
// `<userData>/mcp/` folder, and the goals instance's one start sweep clears them, so this instance
// has no `clearStale` (a second sweep could only delete live files).
//
// The app builds this bundle before the hub and the remote wiring exist, so every lookup (the
// offer store, the session's folder and terminal, the pairing) is read when the tool is called.
// No offer store yet (the remote feature not wired) answers `no_phone`.
import type { StorageProblemCode } from '../../shared/schemas/storageHealth'
import { createMcpConfigs, type McpConfigs } from '../goals/mcp/mcpConfigFile'
import { createMcpEndpoint, type McpEndpoint } from '../mcp/mcpEndpoint'
import { createSessionTokens, type SessionTokens } from '../mcp/sessionTokens'
import { FILES_MCP_SERVER_NAME, createFilesTools, type FilesGrant } from './filesTools'
import type { OfferStore } from './types'

const AREA = 'files'

export interface FilesMcp {
  tokens: SessionTokens<FilesGrant>
  /** No `clearStale`: the goals instance's start sweep clears this server's files too. */
  configs: Pick<McpConfigs, 'write' | 'rebind' | 'remove'>
  endpoint: McpEndpoint<FilesGrant>
}

export function createFilesMcp(deps: {
  /** `app.getPath('userData')`, read when a file is written; configs go in its `mcp/` folder. */
  dir: () => string
  /** Storage health's `remote` reporter: a refused config write shows in `StorageNotice`. */
  report: (code: StorageProblemCode) => void
  /** The offer store, or null while there is none (answered `no_phone`). */
  offers: () => Pick<OfferStore, 'offer'> | null
  folderOf: (sessionId: string) => string | null
  terminalIdFor: (sessionId: string) => string | null
  phonePaired: () => boolean
  /** Code-only log sink. */
  log: (line: string) => void
}): FilesMcp {
  const tokens = createSessionTokens<FilesGrant>()
  const files = createMcpConfigs({
    dir: deps.dir,
    serverName: FILES_MCP_SERVER_NAME,
    area: AREA,
    log: deps.log,
    report: deps.report
  })
  const tools = createFilesTools({
    offers: {
      offer: (sessionId, terminalId, path) => {
        const store = deps.offers()
        // Unreachable: `phonePaired` is asked first, and is false with no store.
        if (store === null) return { ok: false, code: 'not_found' }
        return store.offer(sessionId, terminalId, path)
      }
    },
    folderOf: deps.folderOf,
    terminalIdFor: deps.terminalIdFor,
    phonePaired: () => deps.offers() !== null && deps.phonePaired()
  })
  return {
    tokens,
    configs: { write: files.write, rebind: files.rebind, remove: files.remove },
    endpoint: createMcpEndpoint({
      tokens,
      tools,
      serverName: FILES_MCP_SERVER_NAME,
      area: AREA,
      log: deps.log
    })
  }
}
