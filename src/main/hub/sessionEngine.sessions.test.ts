// The engine hands the sessions server (spec 2026-12-21 scripted sessions, `send_to_session`) to
// the hook listener: with `sessionsMcp` given, `/mcp/sessions` answers its bearer once the send
// settles; without it, the path has no route (404).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { call } from '../api/testSupport'
import { SESSIONS_MCP_PATH } from '../hooks/hookContract'
import { createSessionsMcp } from '../send/sessionsMcp'
import type { SendToSession } from '../send/sessionsTools'
import { ID, disposeHub, startHub } from './test/hubRig'

afterEach(disposeHub)

const TARGET = 'aaaaaaaa-0000-4000-8000-0000000000ff'
const CALL = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'send_to_session', arguments: { sessionId: TARGET, text: 'claim 3' } }
})

describe('session engine and the sessions server', () => {
  it('serves /mcp/sessions on the hook listener for a sessions bearer', async () => {
    const send = vi.fn<SendToSession>(() => Promise.resolve({ ok: true }))
    const sessionsMcp = createSessionsMcp({
      dir: () => '/nonexistent',
      report: () => undefined,
      sendToSession: send,
      log: () => undefined
    })
    const { port } = await startHub({ sessionsMcp })
    const base = `http://127.0.0.1:${port}`
    expect(
      (await call(base, 'POST', SESSIONS_MCP_PATH, { token: 'nope', body: CALL })).status
    ).toBe(401)
    const res = await call(base, 'POST', SESSIONS_MCP_PATH, {
      token: sessionsMcp.tokens.mint({ sessionId: ID }),
      body: CALL
    })
    expect(res.status).toBe(200)
    expect(JSON.parse(res.text)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'Sent.' }] }
    })
    expect(send).toHaveBeenCalledWith(TARGET, 'claim 3')
  })

  it('a removed card revokes its sessions token', async () => {
    const sessionsMcp = createSessionsMcp({
      dir: () => '/nonexistent',
      report: () => undefined,
      sendToSession: () => Promise.resolve({ ok: true }),
      log: () => undefined
    })
    const { hub } = await startHub({ sessionsMcp })
    const token = sessionsMcp.tokens.mint({ sessionId: ID })
    hub.removeLaunched(ID, 'delete')
    expect(sessionsMcp.tokens.resolve(token)).toBeNull()
  })

  it('without a sessions server, /mcp/sessions has no route', async () => {
    const { port } = await startHub()
    const res = await call(`http://127.0.0.1:${port}`, 'POST', SESSIONS_MCP_PATH, {
      token: 'any',
      body: CALL
    })
    expect(res.status).toBe(404)
  })
})
