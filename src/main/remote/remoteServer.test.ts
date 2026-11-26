// The remote server's transport (spec 2026-11-25 §5, §6, and the request-order and keepalive
// bullets of §7): request order, device-token auth, pairing, maxPayload, the desktop's WebSocket
// ping, the stale close and revoke-close. Real `http` + `ws` on 127.0.0.1 port 0 (the e2e profile's
// own bind); no `attach` is passed, so nothing here sends a JSON frame (the per-socket session is
// `remoteSession.test.ts`).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { WebSocket } from 'ws'
import { createRemoteServer, type RemoteServer } from './remoteServer'
import { createRemoteStore, REMOTE_FILENAME, type RemoteStore } from './remoteStore'
import { createPairing, type Pairing } from './pairing'

let dir: string
let store: RemoteStore
let pairing: Pairing
let server: RemoteServer | null
let port: number
let deviceChanges: number

async function start(over: Partial<Parameters<typeof createRemoteServer>[0]> = {}): Promise<void> {
  server = createRemoteServer({
    host: '127.0.0.1',
    port: 0,
    store,
    pairing,
    now: Date.now,
    onListening: (p) => void (port = p),
    onDeviceChange: () => void deviceChanges++,
    log: () => {},
    ...over
  })
  await new Promise<void>((resolve) => {
    const t = setInterval(() => {
      if (port !== 0) {
        clearInterval(t)
        resolve()
      }
    }, 2)
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remote-server-'))
  store = createRemoteStore({ dir, log: () => {} })
  pairing = createPairing({ now: Date.now })
  server = null
  port = 0
  deviceChanges = 0
})
afterEach(() => {
  server?.close()
  rmSync(dir, { recursive: true, force: true })
})

interface Reply {
  status: number
  headers: IncomingHttpHeaders
  body: string
}
function http(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: string } = {}
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, method, path, headers: opts.headers },
      (res) => {
        let body = ''
        res.on('data', (c: Buffer) => (body += c.toString()))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
      }
    )
    req.on('error', reject)
    req.end(opts.body)
  })
}

async function pair(deviceName = 'Pixel'): Promise<string> {
  const { code } = pairing.start()
  const r = await http('POST', '/v1/remote/pair', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, deviceName })
  })
  expect(r.status).toBe(200)
  return (JSON.parse(r.body) as { token: string }).token
}

type Opened = { ws: WebSocket; closed: Promise<number> }
function connect(token: string | null, wsOpts: { autoPong?: boolean } = {}): Promise<Opened> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/remote`, {
    headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    ...wsOpts
  })
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)))
  return new Promise((resolve, reject) => {
    ws.on('open', () => resolve({ ws, closed }))
    ws.on('error', reject)
  })
}

/** The HTTP status an upgrade attempt is refused with. */
function refused(
  path: string,
  headers: Record<string, string>
): Promise<{ status: number; headers: IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers })
    ws.on('unexpected-response', (_req, res) => {
      res.resume()
      resolve({ status: res.statusCode ?? 0, headers: res.headers })
    })
    ws.on('open', () => reject(new Error('upgrade was accepted')))
    ws.on('error', () => {})
  })
}

describe('remote server: request order', () => {
  it('an Origin header is 403 before the upgrade', async () => {
    await start()
    const token = await pair()
    const r = await refused('/v1/remote', {
      Authorization: `Bearer ${token}`,
      Origin: 'https://evil.example'
    })
    expect(r.status).toBe(403)
  })

  it('an Origin header is 403 on the pairing POST too, and burns no code', async () => {
    await start()
    const { code } = pairing.start()
    const r = await http('POST', '/v1/remote/pair', {
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, deviceName: 'x' })
    })
    expect(r.status).toBe(403)
    expect(pairing.claim(code)).toBe('ok')
  })

  it('an upgrade without a token, with a wrong token or the wrong scheme is 401', async () => {
    await start()
    await pair()
    expect((await refused('/v1/remote', {})).status).toBe(401)
    expect((await refused('/v1/remote', { Authorization: 'Bearer nope' })).status).toBe(401)
    expect((await refused('/v1/remote', { Authorization: 'Basic abc' })).status).toBe(401)
  })

  it('an upgrade is 401 when no device is paired', async () => {
    await start()
    expect((await refused('/v1/remote', { Authorization: 'Bearer anything' })).status).toBe(401)
  })

  it('wrong path → 404', async () => {
    await start()
    const token = await pair()
    expect((await refused('/v1/other', { Authorization: `Bearer ${token}` })).status).toBe(404)
    expect((await refused('/', { Authorization: `Bearer ${token}` })).status).toBe(404)
    expect((await http('GET', '/v1/remote')).status).toBe(404)
    expect((await http('GET', '/anything')).status).toBe(404)
    expect((await http('GET', '/v1/remote/pair')).status).toBe(404)
  })

  it('every HTTP answer carries the no-sniff, no-referrer and frame-nothing headers', async () => {
    await start()
    const r = await http('GET', '/nope')
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    expect(r.headers['referrer-policy']).toBe('no-referrer')
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(r.headers['cache-control']).toBe('no-store')
  })

  it('a good token upgrades, and the connection stamps lastSeenAt', async () => {
    await start({ now: () => 4242 })
    const token = await pair()
    const { ws } = await connect(token)
    expect(store.get().device?.lastSeenAt).toBe(4242)
    expect(deviceChanges).toBeGreaterThanOrEqual(2) // the pairing and the connect
    ws.close()
  })
})

describe('remote server: pairing', () => {
  it('a claimed code returns a token, stores only its sha256 and burns the code', async () => {
    await start()
    const { code } = pairing.start()
    const body = JSON.stringify({ code, deviceName: 'Pixel 9' })
    const r = await http('POST', '/v1/remote/pair', { body })
    expect(r.status).toBe(200)
    const { token } = JSON.parse(r.body) as { token: string }
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    const device = store.get().device
    expect(device?.name).toBe('Pixel 9')
    expect(device?.tokenSha256).toBe(createHash('sha256').update(token).digest('hex'))
    expect(readFileSync(join(dir, REMOTE_FILENAME), 'utf8')).not.toContain(token)
    expect((await http('POST', '/v1/remote/pair', { body })).status).toBe(401)
  })

  it('a wrong, used or expired code all answer the same 401 pair_code_invalid', async () => {
    let t = 0
    pairing = createPairing({ now: () => t })
    await start()
    const wrong = await http('POST', '/v1/remote/pair', {
      body: JSON.stringify({ code: 'f'.repeat(64), deviceName: 'x' })
    })
    const { code } = pairing.start()
    t += 200_000
    const expired = await http('POST', '/v1/remote/pair', {
      body: JSON.stringify({ code, deviceName: 'x' })
    })
    expect(wrong.status).toBe(401)
    expect(expired.status).toBe(401)
    expect(JSON.parse(wrong.body)).toEqual({ error: { code: 'pair_code_invalid' } })
    expect(expired.body).toBe(wrong.body)
  })

  it('a body that is not {code, deviceName} is 400 and burns no code', async () => {
    await start()
    const { code } = pairing.start()
    for (const body of [
      '',
      '{',
      '[]',
      JSON.stringify({ code }),
      JSON.stringify({ code, deviceName: '' }),
      JSON.stringify({ code, deviceName: 'x', extra: 1 })
    ]) {
      const r = await http('POST', '/v1/remote/pair', { body })
      expect(r.status).toBe(400)
    }
    expect(pairing.claim(code)).toBe('ok')
  })

  it('a body past the cap is 400 body_too_large', async () => {
    await start()
    const r = await http('POST', '/v1/remote/pair', { body: 'x'.repeat(100_000) })
    expect(r.status).toBe(400)
    expect(JSON.parse(r.body)).toEqual({ error: { code: 'body_too_large' } })
  })

  it('a new pairing replaces the device and closes the old device socket with 4401', async () => {
    await start()
    const oldToken = await pair('Old')
    const { closed } = await connect(oldToken)
    const newToken = await pair('New')
    expect(await closed).toBe(4401)
    expect(store.get().device?.name).toBe('New')
    expect((await refused('/v1/remote', { Authorization: `Bearer ${oldToken}` })).status).toBe(401)
    await connect(newToken)
  })
})

describe('remote server: revoke', () => {
  it('revoke closes the socket with 4401 before revoke returns', async () => {
    await start()
    const token = await pair()
    const { ws, closed } = await connect(token)
    server?.revoke()
    // Before `revoke` returned the socket was already closing with the revoke code and the device
    // was gone (the next test: a frame sent from here on never reaches `attach`).
    expect(ws.readyState === WebSocket.OPEN).toBe(true) // the client has not seen the frame yet
    expect(server?.connections()).toBe(0)
    expect(store.get().device).toBeNull()
    expect(await closed).toBe(4401)
    expect((await refused('/v1/remote', { Authorization: `Bearer ${token}` })).status).toBe(401)
  })

  it('a frame a revoked phone sends right after revoke never reaches attach', async () => {
    const seen: string[] = []
    await start({
      attach: (socket) => socket.on('message', (data) => void seen.push(String(data)))
    })
    const { ws, closed } = await connect(await pair())
    ws.send('before')
    await new Promise((r) => setTimeout(r, 50))
    server?.revoke()
    ws.send('after') // the client has not seen the 4401 yet: this frame is already on the wire
    expect(await closed).toBe(4401)
    await new Promise((r) => setTimeout(r, 50))
    expect(seen).toEqual(['before'])
  })

  it('a frame sent after a new pairing replaced the device never reaches attach', async () => {
    const seen: string[] = []
    await start({
      attach: (socket) => socket.on('message', (data) => void seen.push(String(data)))
    })
    const { ws, closed } = await connect(await pair('Old'))
    await pair('New')
    ws.send('late')
    expect(await closed).toBe(4401)
    await new Promise((r) => setTimeout(r, 50))
    expect(seen).toEqual([])
  })

  it('a revoke the disk refuses throws and leaves the device and its socket alone', async () => {
    await start()
    const token = await pair()
    const { ws } = await connect(token)
    rmSync(dir, { recursive: true, force: true })
    expect(() => server?.revoke()).toThrow('store_write_failed')
    expect(server?.connections()).toBe(1)
    expect(store.get().device).not.toBeNull()
    ws.close()
  })
})

describe('remote server: frames and keepalive', () => {
  it('oversized frame closes the socket', async () => {
    await start()
    const { ws, closed } = await connect(await pair())
    ws.send(Buffer.alloc(1024 * 1024 + 1, 0x61))
    expect(await closed).toBe(1009)
  })

  it('a frame at the limit is accepted', async () => {
    await start()
    const { ws } = await connect(await pair())
    ws.send(Buffer.alloc(1024 * 1024, 0x61))
    await new Promise((r) => setTimeout(r, 50))
    expect(ws.readyState).toBe(WebSocket.OPEN)
    ws.close()
  })

  it('main sends a WebSocket ping every interval and the socket stays open while the phone pongs', async () => {
    await start({ pingMs: 20, staleMs: 80 })
    const { ws } = await connect(await pair())
    let pings = 0
    ws.on('ping', () => pings++)
    await new Promise((r) => setTimeout(r, 250))
    expect(pings).toBeGreaterThanOrEqual(5)
    expect(ws.readyState).toBe(WebSocket.OPEN)
    ws.close()
  })

  it('a socket with no frame and no pong for the stale time is closed', async () => {
    await start({ pingMs: 20, staleMs: 80 })
    const { closed } = await connect(await pair(), { autoPong: false })
    expect(await closed).toBe(1006) // terminated: no close frame was exchanged
  })

  it('any frame from the phone resets the stale timer', async () => {
    await start({ pingMs: 20, staleMs: 80 })
    const { ws } = await connect(await pair(), { autoPong: false })
    const timer = setInterval(() => ws.send('x'), 30)
    await new Promise((r) => setTimeout(r, 300))
    clearInterval(timer)
    expect(ws.readyState).toBe(WebSocket.OPEN)
    ws.close()
  })

  it('a closed socket stops being counted and its timers stop', async () => {
    await start({ pingMs: 20, staleMs: 80 })
    const { ws, closed } = await connect(await pair())
    expect(server?.connections()).toBe(1)
    ws.close()
    await closed
    await new Promise((r) => setTimeout(r, 30))
    expect(server?.connections()).toBe(0)
  })

  it('close() ends every socket', async () => {
    await start()
    const { closed } = await connect(await pair())
    server?.close()
    expect(await closed).toBe(1001)
  })
})

describe('remote server: bind', () => {
  it('binds exactly the host it was given, never every interface', async () => {
    let bound = ''
    await start({
      host: '127.0.0.1',
      onListening: (p, address) => {
        port = p
        bound = address
      }
    })
    expect(bound).toBe('127.0.0.1')
  })

  it('reports a bind error by errno code only', async () => {
    await start()
    const errors: string[] = []
    const second = createRemoteServer({
      host: '127.0.0.1',
      port,
      store,
      pairing,
      now: Date.now,
      onError: (e) => void errors.push(e),
      log: () => {}
    })
    await new Promise((r) => setTimeout(r, 50))
    second.close()
    expect(errors).toEqual(['EADDRINUSE'])
  })
})
