// The engine hands the files server (spec 2026-11-27 file transfer §2) to the hook listener: with
// `filesMcp` given, `/mcp/files` answers its bearer; without it, the path has no route (404).
import { request as httpRequest } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFilesMcp } from '../files/filesMcp'
import type { OfferStore } from '../files/types'
import { FILES_MCP_PATH } from '../hooks/hookContract'
import { ID, TERMINAL, disposeHub, startHub } from './test/hubRig'

afterEach(disposeHub)

function postMcp(
  port: number,
  bearer: string | null,
  body: unknown
): Promise<{ status: number; text: string }> {
  const text = JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path: FILES_MCP_PATH,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(text),
          ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` })
        }
      },
      (res) => {
        let out = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (out += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: out }))
      }
    )
    req.on('error', reject)
    req.end(text)
  })
}

const CALL = {
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'send_to_phone', arguments: { path: '/tmp/x.png' } }
}

describe('session engine and the files server', () => {
  it('serves /mcp/files on the hook listener for a files bearer', async () => {
    const offer = vi.fn<OfferStore['offer']>(() => ({ ok: false, code: 'too_large' }))
    const filesMcp = createFilesMcp({
      dir: () => '/nonexistent',
      report: () => undefined,
      offers: () => ({ offer }),
      folderOf: () => '/work',
      terminalIdFor: (s) => (s === ID ? TERMINAL : null),
      phonePaired: () => true,
      log: () => undefined
    })
    const { port } = await startHub({ filesMcp })
    expect((await postMcp(port, 'not-a-token', CALL)).status).toBe(401)
    const res = await postMcp(port, filesMcp.tokens.mint({ sessionId: ID }), CALL)
    expect(res.status).toBe(200)
    expect(JSON.parse(res.text)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'too_large' }], isError: true }
    })
    expect(offer).toHaveBeenCalledWith(ID, TERMINAL, '/tmp/x.png')
  })

  it('without a files server, /mcp/files has no route', async () => {
    const { port } = await startHub()
    expect((await postMcp(port, 'any', CALL)).status).toBe(404)
  })
})
