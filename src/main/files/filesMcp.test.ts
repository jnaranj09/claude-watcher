// The files MCP server (spec 2026-11-27 file transfer §2): its own bearer tokens behind
// `/mcp/files` (a goals or memory bearer opens nothing there, and a files bearer nothing on
// theirs), its config files in the shared `mcp/` folder, and `send_to_phone` over JSON-RPC.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { FILES_MCP_PATH, GOALS_MCP_PATH, MEMORY_MCP_PATH } from '../hooks/hookContract'
import { createGoalTokens } from '../goals/mcp/goalTokens'
import { MCP_SERVER_NAME } from '../goals/mcp/mcpConfigFile'
import {
  appMcpRoutes,
  createMcpEndpoint,
  mcpRoute,
  type JsonRpcResponse,
  type McpEndpoint,
  type McpRoute
} from '../mcp/mcpEndpoint'
import { createSessionTokens } from '../mcp/sessionTokens'
import { createFilesMcp, type FilesMcp } from './filesMcp'
import { FILES_MCP_SERVER_NAME } from './filesTools'
import type { OfferStore } from './types'

const SEND_TO_PHONE = 'send_to_phone'
const OFFERED_TO_PHONE = 'Offered to the phone.'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'cw-files-mcp-'))
  dirs.push(d)
  return d
}

function server(overrides: { offers?: Pick<OfferStore, 'offer'> | null; paired?: boolean } = {}): {
  mcp: FilesMcp
  userData: string
  offer: Mock<OfferStore['offer']>
  log: Mock<(line: string) => void>
} {
  const userData = tempDir()
  const offer = vi.fn<OfferStore['offer']>(() => ({ ok: false, code: 'not_found' }))
  const log = vi.fn<(line: string) => void>()
  const mcp = createFilesMcp({
    dir: () => userData,
    report: () => undefined,
    offers: () => (overrides.offers === undefined ? { offer } : overrides.offers),
    folderOf: () => '/work',
    terminalIdFor: () => 't1',
    phonePaired: () => overrides.paired ?? true,
    log
  })
  return { mcp, userData, offer, log }
}

const call = (path: unknown): Record<string, unknown> => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: SEND_TO_PHONE, arguments: { path } }
})

describe('createFilesMcp', () => {
  it('a files bearer opens /mcp/files only, and a goals or memory bearer never opens it', () => {
    const files = server().mcp
    const goalTokens = createGoalTokens()
    const goals = createMcpEndpoint({
      tokens: goalTokens,
      tools: { list: () => [], call: () => ({ kind: 'invalid_params' }) },
      serverName: MCP_SERVER_NAME,
      area: 'goals',
      log: () => undefined
    })
    const memoryTokens = createSessionTokens<{ sessionId: string }>()
    const memory = createMcpEndpoint({
      tokens: memoryTokens,
      tools: { list: () => [], call: () => ({ kind: 'invalid_params' }) },
      serverName: 'claude-watcher-memory',
      area: 'memory',
      log: () => undefined
    })
    const routes = appMcpRoutes({ goals, memory, files: files.endpoint }, () => undefined)
    const route = (path: string): McpRoute | undefined => routes.find((r) => r.path === path)
    const filesBearer = `Bearer ${files.tokens.mint({ sessionId: 's1' })}`
    const goalsBearer = `Bearer ${goalTokens.mint({ sessionId: 's1', workspaceId: 'w1', mode: 'worker' })}`
    const memoryBearer = `Bearer ${memoryTokens.mint({ sessionId: 's1' })}`
    expect(route(FILES_MCP_PATH)?.open(goalsBearer)).toBeNull()
    expect(route(FILES_MCP_PATH)?.open(memoryBearer)).toBeNull()
    expect(route(GOALS_MCP_PATH)?.open(filesBearer)).toBeNull()
    expect(route(MEMORY_MCP_PATH)?.open(filesBearer)).toBeNull()
    expect(route(FILES_MCP_PATH)?.open(filesBearer)).not.toBeNull()
  })

  it('serves send_to_phone over JSON-RPC for the bearer’s session', () => {
    const { mcp, offer } = server()
    offer.mockReturnValue({
      ok: true,
      offer: {
        id: 'b'.repeat(32),
        terminalId: 't1',
        name: 'x.png',
        size: 1,
        offeredAt: 0,
        state: 'open'
      }
    })
    const open = mcpRoute(FILES_MCP_PATH, mcp.endpoint, () => undefined).open(
      `Bearer ${mcp.tokens.mint({ sessionId: 's1' })}`
    )
    expect(open?.(call('/tmp/x.png'))).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: OFFERED_TO_PHONE }] }
    } satisfies JsonRpcResponse)
    expect(offer).toHaveBeenCalledWith('s1', 't1', '/tmp/x.png')
  })

  it('with no offer store yet the tool answers no_phone, and the log carries the code only', () => {
    const { mcp, log } = server({ offers: null })
    const open = mcpRoute(FILES_MCP_PATH, mcp.endpoint, () => undefined).open(
      `Bearer ${mcp.tokens.mint({ sessionId: 's1' })}`
    )
    expect(open?.(call('/home/me/secret.txt'))).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'no_phone' }], isError: true }
    } satisfies JsonRpcResponse)
    expect(log.mock.calls).toEqual([
      ['[claude-watcher][files] route=mcp method=tools/call code=no_phone']
    ])
  })

  it('a path that is not a string is invalid params', () => {
    const { mcp, offer } = server()
    const res = mcp.endpoint.handle(call(5), { sessionId: 's1' })
    expect(res).toEqual({
      jsonrpc: '2.0',
      id: 1,
      error: { code: -32602, message: 'Invalid params' }
    } satisfies JsonRpcResponse)
    expect(offer).not.toHaveBeenCalled()
  })

  it('names the files server in its config files, in the mcp folder the goals sweep clears', () => {
    const { mcp, userData } = server()
    const path = mcp.configs.write('s1', 'tok', 'http://127.0.0.1:1/mcp/files')
    expect(path).not.toBeNull()
    expect(path?.startsWith(join(userData, 'mcp'))).toBe(true)
    const text = readFileSync(path ?? '', 'utf8')
    expect(JSON.parse(text)).toEqual({
      mcpServers: {
        [FILES_MCP_SERVER_NAME]: expect.objectContaining({ url: 'http://127.0.0.1:1/mcp/files' })
      }
    })
    mcp.configs.remove('s1')
    expect(existsSync(path ?? '')).toBe(false)
  })
})

describe('appMcpRoutes with the files server', () => {
  const endpoint = (area: string, bearer: string): McpEndpoint<string> => ({
    area,
    resolve: (header) => (header === `Bearer ${bearer}` ? area : null),
    handle: () => null
  })

  it('serves the files server third, at its own path', () => {
    const routes = appMcpRoutes(
      {
        goals: endpoint('goals', 'g'),
        memory: endpoint('memory', 'm'),
        files: endpoint('files', 'f')
      },
      () => undefined
    )
    expect(routes.map((r) => r.path)).toEqual([GOALS_MCP_PATH, MEMORY_MCP_PATH, FILES_MCP_PATH])
    expect(FILES_MCP_PATH).toBe('/mcp/files')
  })

  it('without it, only the goals and memory paths', () => {
    const routes = appMcpRoutes(
      { goals: endpoint('goals', 'g'), memory: endpoint('memory', 'm') },
      () => undefined
    )
    expect(routes.map((r) => r.path)).toEqual([GOALS_MCP_PATH, MEMORY_MCP_PATH])
  })
})
