// The sessions MCP server (spec 2026-12-21 scripted sessions, "MCP server"): its own bearer tokens
// behind `/mcp/sessions` on the REAL hook server (no bearer or another server's bearer is 401
// before the body), `send_to_session` answered once the send settles, the log carrying the code
// only, and the token following the card on `/clear` and going with it.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { call } from '../api/testSupport'
import { createHookChannel } from '../hooks/hookChannel'
import { SESSIONS_MCP_PATH } from '../hooks/hookContract'
import { createHookServer } from '../hooks/hookServer'
import { appMcpRoutes, createMcpEndpoint, type McpEndpoint } from '../mcp/mcpEndpoint'
import { createSessionTokens } from '../mcp/sessionTokens'
import { dropCardState, moveCardState } from '../window/cardState'
import { createSessionsMcp, type SessionsMcp } from './sessionsMcp'
import { SESSIONS_MCP_SERVER_NAME, type SendToSession } from './sessionsTools'

const CALLER = 'aaaaaaaa-0000-4000-8000-000000000001'
const TARGET = 'aaaaaaaa-0000-4000-8000-000000000002'

const dirs: string[] = []
const closers: Array<() => void> = []
afterEach(() => {
  for (const close of closers.splice(0)) close()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function server(send: SendToSession = () => Promise.resolve({ ok: true })): {
  mcp: SessionsMcp
  userData: string
  lines: string[]
} {
  const userData = mkdtempSync(join(tmpdir(), 'cw-sessions-mcp-'))
  dirs.push(userData)
  const lines: string[] = []
  const mcp = createSessionsMcp({
    dir: () => userData,
    report: () => undefined,
    sendToSession: send,
    log: (line) => lines.push(line)
  })
  return { mcp, userData, lines }
}

/** The real hook server on an ephemeral port, serving `sessions` beside stub goals and memory. */
function listen(
  sessions: SessionsMcp,
  more: { goals?: McpEndpoint<{ sessionId: string }>; routeLog?: (line: string) => void } = {}
): Promise<string> {
  const endpoints = {
    goals: more.goals ?? stub('goals'),
    memory: stub('memory'),
    sessions: sessions.endpoint
  }
  const channel = createHookChannel()
  return new Promise((resolve) => {
    const s = createHookServer({
      onHookEvent: () => undefined,
      channel: { resolve: (t) => channel.resolve(t), isLive: () => false },
      log: () => undefined,
      mcpRoutes: appMcpRoutes(endpoints, more.routeLog ?? (() => undefined)),
      port: 0,
      host: '127.0.0.1',
      onListening: (port) => resolve(`http://127.0.0.1:${port}`)
    })
    closers.push(() => s.close())
  })
}

const stub = (area: string): McpEndpoint<{ sessionId: string }> =>
  createMcpEndpoint({
    tokens: createSessionTokens<{ sessionId: string }>(),
    tools: { list: () => [], call: () => ({ kind: 'invalid_params' }) },
    serverName: area,
    area,
    log: () => undefined
  })

const sendCall = (text: string): string =>
  JSON.stringify({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'send_to_session', arguments: { sessionId: TARGET, text } }
  })

describe('createSessionsMcp on the hook listener', () => {
  it('a POST with no bearer is 401, and the send is never called', async () => {
    const send = vi.fn<SendToSession>(() => Promise.resolve({ ok: true }))
    const { mcp } = server(send)
    const base = await listen(mcp)
    const r = await call(base, 'POST', SESSIONS_MCP_PATH, { token: null, body: sendCall('hi') })
    expect(r.status).toBe(401)
    expect(send).not.toHaveBeenCalled()
  })

  it('another server’s bearer is 401 at /mcp/sessions, and a sessions bearer nowhere else', async () => {
    const { mcp } = server()
    const goalsTokens = createSessionTokens<{ sessionId: string }>()
    const goals = createMcpEndpoint({
      tokens: goalsTokens,
      tools: { list: () => [], call: () => ({ kind: 'invalid_params' }) },
      serverName: 'goals',
      area: 'goals',
      log: () => undefined
    })
    const base = await listen(mcp, { goals })
    const goalsToken = goalsTokens.mint({ sessionId: CALLER })
    const sessionsToken = mcp.tokens.mint({ sessionId: CALLER })
    const atSessions = await call(base, 'POST', SESSIONS_MCP_PATH, {
      token: goalsToken,
      body: sendCall('hi')
    })
    const atGoals = await call(base, 'POST', '/mcp/goals', {
      token: sessionsToken,
      body: sendCall('hi')
    })
    expect([atSessions.status, atGoals.status]).toEqual([401, 401])
  })

  it('answers send_to_session for the bearer’s session once the send settles', async () => {
    let settle: (r: Awaited<ReturnType<SendToSession>>) => void = () => undefined
    const send = vi.fn<SendToSession>(() => new Promise((r) => (settle = r)))
    const { mcp, lines } = server(send)
    const base = await listen(mcp)
    const reply = call(base, 'POST', SESSIONS_MCP_PATH, {
      token: mcp.tokens.mint({ sessionId: CALLER }),
      body: sendCall('MARK-5 hello')
    })
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(TARGET, 'MARK-5 hello'))
    settle({ ok: false, code: 'input_has_draft' })
    const r = await reply
    expect(r.status).toBe(200)
    expect(JSON.parse(r.text)).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: {
        content: [
          {
            type: 'text',
            text: 'Not sent: input_has_draft. The operator has a draft in that session; try again later.'
          }
        ],
        isError: true
      }
    })
    expect(lines).toEqual([
      '[claude-watcher][sessions] route=mcp method=tools/call code=input_has_draft'
    ])
  })

  it('a send that rejects is a 500 with a code-only log, never the text', async () => {
    const send: SendToSession = () => Promise.reject(new Error('boom MARK-6'))
    const { mcp } = server(send)
    const routeLines: string[] = []
    const base = await listen(mcp, { routeLog: (l) => routeLines.push(l) })
    const r = await call(base, 'POST', SESSIONS_MCP_PATH, {
      token: mcp.tokens.mint({ sessionId: CALLER }),
      body: sendCall('MARK-6')
    })
    expect(r.status).toBe(500)
    expect(routeLines).toEqual(['[claude-watcher][sessions] route=mcp code=mcp_handler_error'])
  })

  it('names the sessions server in its config files, in the mcp folder the goals sweep clears', () => {
    const { mcp, userData } = server()
    const path = mcp.configs.write(CALLER, 'tok', 'http://127.0.0.1:1/mcp/sessions')
    expect(path?.startsWith(join(userData, 'mcp'))).toBe(true)
    expect(JSON.parse(readFileSync(path ?? '', 'utf8'))).toEqual({
      mcpServers: {
        [SESSIONS_MCP_SERVER_NAME]: expect.objectContaining({
          url: 'http://127.0.0.1:1/mcp/sessions'
        })
      }
    })
  })
})

describe('the sessions token follows the card', () => {
  /** Every other part of the card's state, as no-ops: only the sessions part is under test. */
  function cardDeps(mcp: SessionsMcp): Parameters<typeof moveCardState>[0] {
    const pair = { rebind: () => undefined, forget: () => undefined }
    const tokens = { rebind: () => undefined, revoke: () => undefined }
    const configs = { rebind: () => undefined, remove: () => undefined }
    return {
      pendingTitles: pair,
      sessionSetup: pair,
      hookChannel: tokens,
      hookSettingsFiles: configs,
      goals: null,
      tokens,
      proposals: { rebind: () => undefined, clear: () => undefined },
      mcpConfigs: configs,
      memoryTokens: tokens,
      memoryConfigs: configs,
      memoryActivity: pair,
      memoryRecall: pair,
      memoryStore: null,
      memoryCommands: null,
      memoryExtract: null,
      sessions: { tokens: mcp.tokens, configs: mcp.configs },
      log: () => undefined
    }
  }

  it('a /clear moves the token and the config file to the new id', () => {
    const { mcp } = server()
    const token = mcp.tokens.mint({ sessionId: 'old' })
    const path = mcp.configs.write('old', token, 'http://127.0.0.1:1/mcp/sessions') ?? ''
    moveCardState(cardDeps(mcp), 'old', 'new')
    expect(mcp.tokens.resolve(token)).toEqual({ sessionId: 'new' })
    // The same file (claude keeps its loaded config); removing the new id now removes it.
    mcp.configs.remove('new')
    expect(existsSync(path)).toBe(false)
  })

  it('a removed card revokes the token and deletes the config file', () => {
    const { mcp } = server()
    const token = mcp.tokens.mint({ sessionId: 's1' })
    const path = mcp.configs.write('s1', token, 'http://127.0.0.1:1/mcp/sessions') ?? ''
    dropCardState(cardDeps(mcp), 's1')
    expect(mcp.tokens.resolve(token)).toBeNull()
    expect(existsSync(path)).toBe(false)
  })
})
