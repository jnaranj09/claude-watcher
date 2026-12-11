// `wireRemote`'s `files` seam (spec 2026-11-27 file transfer): the two stores reach the file routes,
// the session id comes from the hub `sessionDeps()` gives, and the offer list reaches each socket
// as `files.offers`. Without `files`, the file route is 404. The `tags` and `pastSessions` stores
// reach each socket the same way, as `tags` and `past.changed` (spec 2026-12-10). Real store, real
// server.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { WebSocket } from 'ws'
import { CH } from '../../shared/ipc/contract'
import type { RemoteState } from '../../shared/schemas/remote'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'
import type { FileOffer } from '../../shared/remote/files'
import type { Tag } from '../../shared/schemas/tag'
import type { TrustedIpc } from '../ipc/trustedIpc'
import { makeFakeContext } from '../api/testSupport'
import { remoteCommands } from './commands'
import { makeFakeHub, makeFakeTerminals } from './test/testRemote'
import { wireRemote, type RemoteWiring } from './wireRemote'

type Handler = (event: unknown, raw?: unknown) => unknown
type WireDeps = Parameters<typeof wireRemote>[0]
let dir: string
let handlers: Map<string, Handler>
let wiring: RemoteWiring | null
let sockets: WebSocket[]

const OFFER: FileOffer = {
  id: 'b'.repeat(32),
  terminalId: 't1',
  name: 'report.pdf',
  size: 3,
  offeredAt: 7,
  state: 'open'
}

function wire(over: Partial<WireDeps>): void {
  handlers = new Map()
  const ipc = { handle: (c: string, h: Handler) => handlers.set(c, h), on: () => {} }
  wiring = wireRemote({
    dir,
    ipc: ipc as unknown as TrustedIpc,
    push: () => {},
    report: () => {},
    smoke: false,
    profile: 'e2e',
    port: 0,
    log: () => {},
    sessionDeps: () => ({
      hub: makeFakeHub({ sessionIdForTerminal: (t) => (t === 't1' ? 'sess-1' : null) }),
      terminals: makeFakeTerminals(),
      commands: remoteCommands,
      context: makeFakeContext().ctx,
      appVersion: '9.9.9'
    }),
    ...over
  })
}
const call = (channel: string, arg?: unknown): unknown => handlers.get(channel)?.({}, arg)

/** Turn the server on and pair: the port and the device token. */
async function paired(): Promise<{ port: number; token: string }> {
  call(CH.remoteSetEnabled, { enabled: true })
  for (let i = 0; i < 200; i++) {
    if ((call(CH.remoteState) as RemoteState).health === 'listening') break
    await new Promise((r) => setTimeout(r, 5))
  }
  const offer = call(CH.remotePairStart) as { port: number; code: string }
  const res = await http(
    offer.port,
    'POST',
    '/v1/remote/pair',
    {},
    JSON.stringify({
      code: offer.code,
      deviceName: 'Pixel'
    })
  )
  return { port: offer.port, token: (JSON.parse(res.body) as { token: string }).token }
}

function http(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string>,
  body: string
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let text = ''
      res.on('data', (c: Buffer) => (text += c.toString()))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wire-remote-files-'))
  sockets = []
  wiring = null
})
afterEach(() => {
  for (const s of sockets) s.terminate()
  wiring?.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('wireRemote files', () => {
  it('an upload reaches the upload store under the session the hub maps the terminal to', async () => {
    const saved: Array<{ sessionId: string; name: string }> = []
    wire({
      files: {
        uploads: {
          save: async (sessionId, name, body) => {
            for await (const _chunk of body) void _chunk
            saved.push({ sessionId, name })
            return { ok: true, path: '/u/sess-1/a.txt' }
          }
        },
        offers: {
          open: () => ({ ok: false, code: 'offer_not_found' }),
          list: () => [],
          onChange: () => () => {}
        }
      }
    })
    const { port, token } = await paired()
    const res = await http(
      port,
      'POST',
      '/v1/remote/files?terminal=t1',
      { Authorization: `Bearer ${token}`, 'x-file-name': 'a.txt', 'Content-Length': '3' },
      'abc'
    )
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ path: '/u/sess-1/a.txt' })
    expect(saved).toEqual([{ sessionId: 'sess-1', name: 'a.txt' }])
    const gone = await http(
      port,
      'POST',
      '/v1/remote/files?terminal=t9',
      { Authorization: `Bearer ${token}`, 'x-file-name': 'a.txt', 'Content-Length': '3' },
      'abc'
    )
    expect(gone.status).toBe(404)
  })

  it('a socket gets the offer list as files.offers after welcome', async () => {
    wire({
      files: {
        uploads: { save: () => Promise.resolve({ ok: false, code: 'internal' }) },
        offers: {
          open: () => ({ ok: false, code: 'offer_not_found' }),
          list: () => [OFFER],
          onChange: () => () => {}
        }
      }
    })
    const { port, token } = await paired()
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/remote`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    sockets.push(ws)
    // Resolves on the first files.offers frame; the test's own timeout is the deadline.
    const offersFrame = new Promise<{ type: string; offers?: FileOffer[] }>((resolve) => {
      ws.on('message', (d) => {
        const frame = JSON.parse(d.toString()) as { type: string; offers?: FileOffer[] }
        if (frame.type === 'files.offers') resolve(frame)
      })
    })
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve())
      ws.on('error', reject)
    })
    ws.send(JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' }))
    expect((await offersFrame).offers).toEqual([OFFER])
  })

  it('a socket gets the tag list after welcome and past.changed when the Past store changes', async () => {
    const TAG: Tag = { id: 't1', name: 'urgent', color: 'red', workspaceId: null }
    const pastListeners: Array<() => void> = []
    wire({
      tags: { list: () => [TAG], onChange: () => () => {} },
      pastSessions: {
        onChange: (cb) => {
          pastListeners.push(cb)
          return () => {}
        }
      }
    })
    const { port, token } = await paired()
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/remote`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    sockets.push(ws)
    const frames: Array<{ type: string; tags?: Tag[] }> = []
    const waiters: Array<{ type: string; resolve: () => void }> = []
    ws.on('message', (d) => {
      const frame = JSON.parse(d.toString()) as { type: string; tags?: Tag[] }
      frames.push(frame)
      for (const w of waiters.filter((x) => x.type === frame.type)) w.resolve()
    })
    // Resolves on the next frame of that type; the test's own timeout is the deadline.
    const seen = (type: string): Promise<void> =>
      new Promise((resolve) => void waiters.push({ type, resolve }))
    const tagsFrame = seen('tags')
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve())
      ws.on('error', reject)
    })
    ws.send(JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' }))
    await tagsFrame
    expect(frames.find((f) => f.type === 'tags')?.tags).toEqual([TAG])
    const changed = seen('past.changed')
    for (const cb of pastListeners) cb()
    await changed
    expect(frames.filter((f) => f.type === 'past.changed')).toHaveLength(1)
  })

  it('without files the file route is 404', async () => {
    wire({})
    const { port, token } = await paired()
    const res = await http(
      port,
      'POST',
      '/v1/remote/files?terminal=t1',
      { Authorization: `Bearer ${token}`, 'x-file-name': 'a.txt', 'Content-Length': '3' },
      'abc'
    )
    expect(res.status).toBe(404)
  })
})
