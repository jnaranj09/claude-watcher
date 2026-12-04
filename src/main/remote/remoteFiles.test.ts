// The remote server's file routes (spec 2026-11-27-file-transfer): `POST /v1/remote/files` (the
// phone uploads) and `GET /v1/remote/files/<offerId>` (the phone downloads what claude offered).
// Real `node:http` on 127.0.0.1 port 0, the REAL pairing and remote store; the upload store and the
// offer store are fakes, so each test names exactly what the route sees.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as http from 'node:http'
import type * as fsModule from 'node:fs'
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { connect as netConnect } from 'node:net'
import { join } from 'node:path'
import { FILE_MAX_BYTES, UploadAnswerSchema } from '../../shared/remote/files'
import type { OfferStore, UploadStore } from '../files/types'
import { createRemoteServer, type RemoteServer } from './remoteServer'
import { createRemoteStore, type RemoteStore } from './remoteStore'
import { createPairing, type Pairing } from './pairing'
import { handleUpload, type RemoteFilesDeps } from './remoteFiles'
import { REMOTE_FILE_TIMEOUT_MS, REMOTE_REQUEST_TIMEOUT_MS } from './remoteContract'
import { createUploadStore } from '../files/uploadStore'

// Pass-through: only records the servers `createRemoteServer` makes, so a test can read
// `requestTimeout` without the `RemoteServer` interface exposing the server.
const created = vi.hoisted(() => ({ servers: [] as { requestTimeout: number }[] }))
vi.mock('node:http', async (importOriginal) => {
  const actual = await importOriginal<typeof http>()
  const createServer = ((...args: Parameters<typeof actual.createServer>) => {
    const s = actual.createServer(...args)
    created.servers.push(s)
    return s
  }) as typeof actual.createServer
  return { ...actual, default: { ...actual, createServer }, createServer }
})

// Pass-through, except that a test can make the upload store's folder mkdir fail with an errno
// code (the REAL store's disk failures, end to end through the route).
const fsFault = vi.hoisted(() => ({ mkdirCode: null as string | null }))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fsModule>()
  const mkdirSync = ((path: fsModule.PathLike, ...rest: unknown[]) => {
    if (fsFault.mkdirCode !== null && String(path).includes('uploads')) {
      throw Object.assign(new Error('mkdir failed'), { code: fsFault.mkdirCode })
    }
    return (actual.mkdirSync as (...a: unknown[]) => unknown)(path, ...rest)
  }) as typeof actual.mkdirSync
  return { ...actual, default: { ...actual, mkdirSync }, mkdirSync }
})

const ID = 'a'.repeat(32)
const NAME = 'résumé (1).pdf'

let dir: string
let store: RemoteStore
let pairing: Pairing
let server: RemoteServer | null
let port: number
let logs: string[]
let saveCalls: { sessionId: string; name: string; bytes: Buffer; declared: number | null }[]
let saveAnswer: Awaited<ReturnType<UploadStore['save']>>
let openCalls: string[]
let openAnswer: (id: string) => ReturnType<OfferStore['open']>

function files(): RemoteFilesDeps {
  return {
    uploads: {
      async save(sessionId, name, body, declared) {
        const chunks: Buffer[] = []
        for await (const c of body) chunks.push(typeof c === 'string' ? Buffer.from(c) : c)
        saveCalls.push({ sessionId, name, bytes: Buffer.concat(chunks), declared })
        return saveAnswer
      }
    },
    offers: {
      open(id) {
        openCalls.push(id)
        return openAnswer(id)
      }
    },
    sessionIdForTerminal: (t) => (t === 'term-1' ? 'sess-1' : null)
  }
}

async function start(
  withFiles = true,
  over: Partial<Parameters<typeof createRemoteServer>[0]> = {}
): Promise<void> {
  server = createRemoteServer({
    host: '127.0.0.1',
    port: 0,
    store,
    pairing,
    now: Date.now,
    onListening: (p) => void (port = p),
    log: (l) => void logs.push(l),
    ...(withFiles ? { files: files() } : {}),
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
  dir = mkdtempSync(join(tmpdir(), 'remote-files-'))
  store = createRemoteStore({ dir, log: () => {} })
  pairing = createPairing({ now: Date.now })
  server = null
  port = 0
  logs = []
  saveCalls = []
  saveAnswer = { ok: true, path: '/home/u/uploads/sess-1/x-resume.pdf' }
  openCalls = []
  openAnswer = () => ({ ok: false, code: 'offer_not_found' })
  fsFault.mkdirCode = null
})
afterEach(() => {
  server?.close()
  rmSync(dir, { recursive: true, force: true })
})

interface Reply {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}
function send(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: Buffer | string } = {}
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, method, path, headers: opts.headers },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks)
          })
        )
      }
    )
    req.on('error', reject)
    req.end(opts.body)
  })
}
const code = (r: Reply): string =>
  (JSON.parse(r.body.toString()) as { error: { code: string } }).error.code

async function pair(): Promise<string> {
  const { code: pairCode } = pairing.start()
  const r = await send('POST', '/v1/remote/pair', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: pairCode, deviceName: 'Pixel' })
  })
  expect(r.status).toBe(200)
  return (JSON.parse(r.body.toString()) as { token: string }).token
}

function upload(
  token: string | null,
  opts: { terminal?: string; name?: string; body?: Buffer; headers?: Record<string, string> } = {}
): Promise<Reply> {
  const body = opts.body ?? Buffer.from('hello')
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'x-file-name': opts.name ?? encodeURIComponent(NAME),
    ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    ...opts.headers
  }
  const query = opts.terminal === undefined ? '?terminal=term-1' : `?terminal=${opts.terminal}`
  return send('POST', `/v1/remote/files${query}`, { headers, body })
}

function download(
  token: string | null,
  id = ID,
  headers: Record<string, string> = {}
): Promise<Reply> {
  return send('GET', `/v1/remote/files/${id}`, {
    headers: { ...(token === null ? {} : { Authorization: `Bearer ${token}` }), ...headers }
  })
}

describe('remote files: request order', () => {
  it('an Origin header is 403 on both routes, before the token and the stores', async () => {
    await start()
    const token = await pair()
    const origin = { Origin: 'https://evil.example' }
    expect((await upload(token, { headers: origin })).status).toBe(403)
    expect((await download(token, ID, origin)).status).toBe(403)
    expect(saveCalls).toEqual([])
    expect(openCalls).toEqual([])
  })

  it('an Origin header with no token, or a wrong one, is 403 (not 401) on both routes', async () => {
    await start()
    await pair()
    const origin = { Origin: 'https://evil.example' }
    for (const token of [null, 'f'.repeat(64)]) {
      expect((await upload(token, { headers: origin })).status).toBe(403)
      expect((await download(token, ID, origin)).status).toBe(403)
    }
    expect(saveCalls).toEqual([])
    expect(openCalls).toEqual([])
  })

  it('no token and a wrong token are 401 on both routes', async () => {
    await start()
    await pair()
    for (const token of [null, 'f'.repeat(64)]) {
      expect((await upload(token)).status).toBe(401)
      expect((await download(token)).status).toBe(401)
    }
    expect(saveCalls).toEqual([])
    expect(openCalls).toEqual([])
  })

  it('a token with no paired device is 401', async () => {
    await start()
    expect((await upload('f'.repeat(64))).status).toBe(401)
  })

  it('without files deps the routes do not exist (404)', async () => {
    await start(false)
    const token = await pair()
    expect((await upload(token)).status).toBe(404)
    expect((await download(token)).status).toBe(404)
  })

  it('another method or path under the files route is 404', async () => {
    await start()
    const token = await pair()
    const auth = { Authorization: `Bearer ${token}` }
    expect((await send('GET', '/v1/remote/files', { headers: auth })).status).toBe(404)
    expect((await send('POST', `/v1/remote/files/${ID}`, { headers: auth })).status).toBe(404)
    expect(openCalls).toEqual([])
  })

  it('a path that only looks like a files route, HEAD and OPTIONS: 401 without a token, 404 with one', async () => {
    await start()
    const token = await pair()
    const probes: [string, string][] = [
      ['GET', '/v1/remote/files/../x'],
      ['GET', '/v1/remote/files/'],
      ['GET', `/v1/remote/files/${ID}/`],
      ['HEAD', `/v1/remote/files/${ID}`],
      ['OPTIONS', `/v1/remote/files/${ID}`],
      ['OPTIONS', '/v1/remote/files']
    ]
    for (const [method, path] of probes) {
      expect([method, path, (await send(method, path)).status]).toEqual([method, path, 401])
      const authed = await send(method, path, { headers: { Authorization: `Bearer ${token}` } })
      expect([method, path, authed.status]).toEqual([method, path, 404])
    }
    expect(openCalls).toEqual([])
  })
})

describe('remote files: request deadlines', () => {
  it('the defaults: Node’s own 300 s for every request, 30 min for an authenticated file route', async () => {
    created.servers.length = 0
    await start()
    const remote = created.servers.at(-1)
    expect(REMOTE_REQUEST_TIMEOUT_MS).toBe(http.createServer().requestTimeout)
    expect(REMOTE_REQUEST_TIMEOUT_MS).toBe(300_000)
    expect(REMOTE_FILE_TIMEOUT_MS).toBe(30 * 60 * 1000)
    // Node's own check cannot be lengthened for one route, so the server's per-request deadline
    // replaces it (0 = Node's check off; the deadline enforces the same 300 s).
    expect(remote?.requestTimeout).toBe(0)
  })

  /** Sends `first`, waits `pauseMs`, then `rest`; resolves the status (0 when the socket died). */
  function trickle(
    path: string,
    headers: Record<string, string>,
    first: string,
    rest: string,
    pauseMs: number
  ): Promise<number> {
    return new Promise((resolve) => {
      const req = httpRequest({ host: '127.0.0.1', port, method: 'POST', path, headers }, (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      })
      req.on('error', () => resolve(0))
      req.write(first)
      setTimeout(() => {
        if (!req.destroyed) req.end(rest)
      }, pauseMs)
    })
  }

  it('an unauthenticated request that trickles its body is cut at the short deadline (408)', async () => {
    await start(true, { requestTimeoutMs: 150, fileRequestTimeoutMs: 10_000 })
    const body = JSON.stringify({ code: 'x', deviceName: 'y' })
    const status = await trickle(
      '/v1/remote/pair',
      { 'Content-Type': 'application/json', 'Content-Length': String(body.length) },
      body.slice(0, 5),
      body.slice(5),
      600
    )
    expect(status).toBe(408)
    expect(logs).toContain('[claude-watcher][remote] code=request_timeout')
  })

  it('an authenticated upload outlives the short deadline', async () => {
    await start(true, { requestTimeoutMs: 150, fileRequestTimeoutMs: 10_000 })
    const token = await pair()
    const status = await trickle(
      '/v1/remote/files?terminal=term-1',
      { Authorization: `Bearer ${token}`, 'x-file-name': 'a.txt', 'Content-Length': '10' },
      'hello',
      'world',
      600
    )
    expect(status).toBe(200)
    expect(saveCalls.map((c) => c.bytes.toString())).toEqual(['helloworld'])
  })

  /** A raw request that declares a large body and trickles it; resolves the ms until the server
   *  closes the socket, or rejects when it stays open past `limitMs`. */
  function trickleUntilClosed(head: string, limitMs = 2000): Promise<number> {
    return new Promise((resolve, reject) => {
      const started = Date.now()
      const socket = netConnect(port, '127.0.0.1')
      let drip: NodeJS.Timeout | null = null
      const giveUp = setTimeout(() => {
        if (drip !== null) clearInterval(drip)
        socket.destroy()
        reject(new Error('socket still open'))
      }, limitMs)
      socket.on('error', () => {})
      socket.on('data', () => {})
      socket.on('close', () => {
        clearTimeout(giveUp)
        if (drip !== null) clearInterval(drip)
        resolve(Date.now() - started)
      })
      socket.write(`${head}Host: x\r\nContent-Length: 1000000\r\n\r\nabc`)
      drip = setInterval(() => {
        if (!socket.destroyed) socket.write('a')
      }, 30)
    })
  }

  it('a refused request (403, 404, 401) with a trickled body does not keep its socket', async () => {
    await start(true, { requestTimeoutMs: 150, fileRequestTimeoutMs: 10_000 })
    const heads = [
      'POST /v1/remote/pair HTTP/1.1\r\nOrigin: https://evil.example\r\n',
      'POST /nope HTTP/1.1\r\n',
      'POST /v1/remote/files?terminal=term-1 HTTP/1.1\r\n'
    ]
    for (const head of heads) {
      await expect(trickleUntilClosed(head)).resolves.toBeLessThan(2000)
    }
  })

  it('an authenticated GET answered 200 with a trickled body is cut at the file deadline', async () => {
    const path = join(dir, 'offered.bin')
    writeFileSync(path, 'x')
    openAnswer = () => ({ ok: true, path, name: 'a.bin', size: 1 })
    await start(true, { requestTimeoutMs: 10_000, fileRequestTimeoutMs: 150 })
    const token = await pair()
    await expect(
      trickleUntilClosed(
        `GET /v1/remote/files/${ID} HTTP/1.1\r\nAuthorization: Bearer ${token}\r\n`
      )
    ).resolves.toBeLessThan(2000)
  })

  it('the refusals that leave the body unread say Connection: close', async () => {
    await start()
    const origin = await send('GET', '/nope', { headers: { Origin: 'https://evil.example' } })
    const notFound = await send('GET', '/nope')
    const noToken = await download(null)
    const tooBig = await send('POST', '/v1/remote/pair', {
      headers: { 'Content-Type': 'application/json' },
      body: 'x'.repeat(5000)
    })
    for (const r of [origin, notFound, noToken, tooBig]) {
      expect([r.status, r.headers.connection]).toEqual([r.status, 'close'])
    }
  })

  it('the file route has its own deadline too', async () => {
    await start(true, { requestTimeoutMs: 10_000, fileRequestTimeoutMs: 150 })
    const token = await pair()
    const status = await trickle(
      '/v1/remote/files?terminal=term-1',
      { Authorization: `Bearer ${token}`, 'x-file-name': 'a.txt', 'Content-Length': '10' },
      'hello',
      'world',
      600
    )
    expect(status).toBe(408)
  })
})

describe('remote files: upload', () => {
  it('an unknown or missing terminal is 404 terminal_not_found', async () => {
    await start()
    const token = await pair()
    for (const terminal of ['nope', '']) {
      const r = await upload(token, { terminal })
      expect(r.status).toBe(404)
      expect(code(r)).toBe('terminal_not_found')
    }
    expect(saveCalls).toEqual([])
  })

  it('a name header that does not decode, or none, is 400 name_invalid', async () => {
    await start()
    const token = await pair()
    for (const name of ['%E0%A4%A', '']) {
      const r = await upload(token, { name })
      expect(r.status).toBe(400)
      expect(code(r)).toBe('name_invalid')
    }
    expect(saveCalls).toEqual([])
  })

  it('a decoded name longer than FILE_NAME_MAX is 400 name_invalid', async () => {
    await start()
    const token = await pair()
    const r = await upload(token, { name: 'a'.repeat(256) })
    expect(r.status).toBe(400)
    expect(code(r)).toBe('name_invalid')
  })

  it('a content-length over the cap is 413 before the body is read', async () => {
    await start()
    const token = await pair()
    const r = await new Promise<Reply>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/v1/remote/files?terminal=term-1',
          headers: {
            Authorization: `Bearer ${token}`,
            'x-file-name': 'big.bin',
            'Content-Length': String(FILE_MAX_BYTES + 1)
          }
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (c: Buffer) => chunks.push(c))
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks)
            })
          )
        }
      )
      req.on('error', reject)
      // Headers only: the answer must come without a single body byte sent.
      req.flushHeaders()
    })
    expect(r.status).toBe(413)
    expect(code(r)).toBe('too_large')
    expect(saveCalls).toEqual([])
  })

  it('a good upload is 200 {path}, and save got the session, the decoded name and the bytes', async () => {
    await start()
    const token = await pair()
    const body = Buffer.from('the file bytes')
    const r = await upload(token, { body })
    expect(r.status).toBe(200)
    expect(UploadAnswerSchema.parse(JSON.parse(r.body.toString()))).toEqual({
      path: '/home/u/uploads/sess-1/x-resume.pdf'
    })
    expect(saveCalls).toEqual([
      { sessionId: 'sess-1', name: NAME, bytes: body, declared: body.length }
    ])
  })

  it.each([
    ['too_large', 413],
    ['name_invalid', 400],
    ['disk_full', 507],
    ['internal', 500]
  ] as const)('save refusing with %s is %i', async (refusal, status) => {
    saveAnswer = { ok: false, code: refusal }
    await start()
    const token = await pair()
    const r = await upload(token)
    expect(r.status).toBe(status)
    expect(code(r)).toBe(refusal)
  })

  it('a chunked body past the cap (no content-length) is 413 too_large, not a reset', async () => {
    const uploads = createUploadStore({ dir, now: Date.now, report: () => {}, log: () => {} })
    await start(true, { files: { ...files(), uploads } })
    const token = await pair()
    const r = await new Promise<Reply>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/v1/remote/files?terminal=term-1',
          headers: { Authorization: `Bearer ${token}`, 'x-file-name': 'big.bin' }
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (c: Buffer) => chunks.push(c))
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks)
            })
          )
        }
      )
      // The server closes after its answer: a write past that point may fail, the answer stands.
      req.on('error', () => {})
      req.on('close', () => setTimeout(() => reject(new Error('no answer')), 2000).unref())
      const chunk = Buffer.alloc(1024 * 1024)
      let sent = 0
      const pump = (): void => {
        while (sent <= FILE_MAX_BYTES && !req.destroyed) {
          sent += chunk.length
          if (!req.write(chunk)) {
            req.once('drain', pump)
            return
          }
        }
        if (!req.destroyed) req.end()
      }
      pump()
    })
    expect(r.status).toBe(413)
    expect(code(r)).toBe('too_large')
    expect(r.headers.connection).toBe('close')
  })

  it('with the real store: a name that sanitises to nothing is 400 name_invalid, not a hang-up', async () => {
    const uploads = createUploadStore({ dir, now: Date.now, report: () => {}, log: () => {} })
    await start(true, { files: { ...files(), uploads } })
    const token = await pair()
    for (const name of ['%2F', '..%2F', 'a%2F']) {
      const r = await upload(token, { name })
      expect([name, r.status, code(r)]).toEqual([name, 400, 'name_invalid'])
      expect(r.headers.connection).toBe('close')
    }
  })

  it('with the real store: a full disk before the body is read is 507 disk_full, other failures 500 internal', async () => {
    const uploads = createUploadStore({ dir, now: Date.now, report: () => {}, log: () => {} })
    await start(true, { files: { ...files(), uploads } })
    const token = await pair()
    for (const [errno, status, answer] of [
      ['ENOSPC', 507, 'disk_full'],
      ['EACCES', 500, 'internal']
    ] as const) {
      fsFault.mkdirCode = errno
      const r = await upload(token)
      expect([errno, r.status, code(r)]).toEqual([errno, status, answer])
      expect(r.headers.connection).toBe('close')
    }
  })

  it('a client that aborts mid-body: save sees the stream error, no 200, and the server lives', async () => {
    let sawError = false
    let handled: Promise<void> = Promise.resolve()
    const deps: RemoteFilesDeps = {
      uploads: {
        async save(_s, _n, body) {
          try {
            for await (const _c of body) void _c
          } catch {
            sawError = true
          }
          // A store that (wrongly) says ok anyway: the route must still not answer 200.
          return { ok: true, path: '/x' }
        }
      },
      offers: { open: () => ({ ok: false, code: 'offer_not_found' }) },
      sessionIdForTerminal: () => 'sess-1'
    }
    let status: number | null = null
    let headersSent = false
    const own = http.createServer((req, res) => {
      handled = handleUpload(req, res, deps, (l) => void logs.push(l)).then(() => {
        status = res.statusCode
        headersSent = res.headersSent
      })
    })
    await new Promise<void>((resolve) => own.listen(0, '127.0.0.1', resolve))
    const ownPort = (own.address() as { port: number }).port
    await new Promise<void>((resolve) => {
      const req = httpRequest({
        host: '127.0.0.1',
        port: ownPort,
        method: 'POST',
        path: '/v1/remote/files?terminal=term-1',
        headers: { 'x-file-name': 'a.bin', 'Content-Length': '1000' }
      })
      req.on('error', () => resolve())
      req.write(Buffer.alloc(100))
      setTimeout(() => {
        req.destroy()
        resolve()
      }, 50)
    })
    await vi.waitFor(() => expect(sawError).toBe(true))
    await handled
    expect(headersSent && status === 200).toBe(false)
    expect(logs).toContain('[claude-watcher][remote] code=upload_aborted')
    own.close()
    own.closeAllConnections()
  })
})

describe('remote files: download', () => {
  function offerFile(bytes: Buffer, name = NAME): string {
    const path = join(dir, 'offered.bin')
    writeFileSync(path, bytes)
    openAnswer = () => ({ ok: true, path, name, size: bytes.length })
    return path
  }

  it('an open offer is 200 with octet-stream, length, an RFC 5987 attachment and the bytes', async () => {
    const bytes = Buffer.from('offered bytes \u0000ÿ')
    offerFile(bytes)
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(200)
    expect(r.headers['content-type']).toBe('application/octet-stream')
    expect(r.headers['content-length']).toBe(String(bytes.length))
    const disposition = r.headers['content-disposition'] ?? ''
    expect(disposition.startsWith('attachment;')).toBe(true)
    const star = /filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1] ?? ''
    expect(decodeURIComponent(star)).toBe(NAME)
    expect(disposition).toBe(
      `attachment; filename="r_sum_ (1).pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9%20%281%29.pdf`
    )
    expect(r.body.equals(bytes)).toBe(true)
    expect(openCalls).toEqual([ID])
  })

  it('a name with a quote, a backslash and CR/LF is one header with a safe fallback', async () => {
    const name = 'a"b\\c\r\nX: y.txt'
    offerFile(Buffer.from('z'), name)
    await start()
    const token = await pair()
    const r = await new Promise<{ raw: string[]; headers: IncomingHttpHeaders }>(
      (resolve, reject) => {
        const req = httpRequest(
          {
            host: '127.0.0.1',
            port,
            method: 'GET',
            path: `/v1/remote/files/${ID}`,
            headers: { Authorization: `Bearer ${token}` }
          },
          (res) => {
            res.resume()
            res.on('end', () => resolve({ raw: res.rawHeaders, headers: res.headers }))
          }
        )
        req.on('error', reject)
        req.end()
      }
    )
    const names = r.raw.filter((_, i) => i % 2 === 0).map((h) => h.toLowerCase())
    expect(names.filter((h) => h === 'content-disposition')).toHaveLength(1)
    expect(names).not.toContain('x')
    expect(r.headers['content-disposition']).toBe(
      `attachment; filename="a_b_c__X: y.txt"; filename*=UTF-8''a%22b%5Cc%0D%0AX%3A%20y.txt`
    )
  })

  it('an empty offered file is 200 with no bytes', async () => {
    offerFile(Buffer.alloc(0))
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(200)
    expect(r.headers['content-length']).toBe('0')
    expect(r.body.length).toBe(0)
  })

  it('an unknown id is 404 offer_not_found', async () => {
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(404)
    expect(code(r)).toBe('offer_not_found')
  })

  it('an id that is not 32 hex is 404 without calling open', async () => {
    await start()
    const token = await pair()
    for (const id of ['A'.repeat(32), 'a'.repeat(31), 'a'.repeat(33), `${'a'.repeat(30)}..`]) {
      const r = await download(token, id)
      expect(r.status).toBe(404)
      expect(code(r)).toBe('offer_not_found')
    }
    expect(openCalls).toEqual([])
  })

  it('a gone file (open says so) is 410 file_gone', async () => {
    openAnswer = () => ({ ok: false, code: 'file_gone' })
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(410)
    expect(code(r)).toBe('file_gone')
  })

  it('a file removed after open() is 410 file_gone', async () => {
    const path = offerFile(Buffer.from('abc'))
    const inner = openAnswer
    openAnswer = (id) => {
      const out = inner(id)
      unlinkSync(path)
      return out
    }
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(410)
    expect(code(r)).toBe('file_gone')
  })

  it('a file swapped for a symlink after open() is 410 with no file bytes', async () => {
    const secret = join(dir, 'secret.txt')
    writeFileSync(secret, 'TOP-SECRET')
    const path = offerFile(Buffer.from('TOP-SECRE!'))
    const inner = openAnswer
    openAnswer = (id) => {
      const out = inner(id)
      unlinkSync(path)
      symlinkSync(secret, path)
      return out
    }
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(410)
    expect(code(r)).toBe('file_gone')
    expect(r.body.toString()).not.toContain('TOP-SECRET')
  })

  it('a handle that is not a regular file, at the size open() checked, is 410 with no body', async () => {
    const folder = join(dir, 'offered-dir')
    mkdirSync(folder)
    openAnswer = () => ({ ok: true, path: folder, name: NAME, size: statSync(folder).size })
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(410)
    expect(code(r)).toBe('file_gone')
    expect(r.headers['content-disposition']).toBeUndefined()
  })

  it('a file whose size changed after open() is 410 file_gone', async () => {
    const path = offerFile(Buffer.from('abc'))
    const inner = openAnswer
    openAnswer = (id) => {
      const out = inner(id)
      writeFileSync(path, 'abcdef')
      return out
    }
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(410)
  })

  it('a file that grew past FILE_MAX_BYTES (open says so) is 413 with no file bytes', async () => {
    openAnswer = () => ({ ok: false, code: 'too_large' })
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(413)
    expect(code(r)).toBe('too_large')
  })

  it('a file that grew past FILE_MAX_BYTES after open() is 413 with no file bytes', async () => {
    const path = offerFile(Buffer.from('abc'))
    const inner = openAnswer
    openAnswer = (id) => {
      const out = inner(id)
      truncateSync(path, FILE_MAX_BYTES + 1) // sparse: cheap
      return out
    }
    await start()
    const token = await pair()
    const r = await download(token)
    expect(r.status).toBe(413)
    expect(code(r)).toBe('too_large')
    expect(r.body.length).toBeLessThan(100)
  })
})

describe('remote files: logs', () => {
  it('no log line holds the name, the path, the offer id or the token', async () => {
    const path = join(dir, 'offered.bin')
    writeFileSync(path, 'x')
    await start()
    const token = await pair()
    // A spread of answers: refusals, an abort-free success, a gone file.
    await upload(token, { name: '%E0%A4%A' })
    await upload(token, { terminal: 'nope' })
    saveAnswer = { ok: false, code: 'internal' }
    await upload(token)
    openAnswer = () => ({ ok: true, path, name: NAME, size: 99 })
    await download(token)
    openAnswer = () => ({ ok: true, path: join(dir, 'missing'), name: NAME, size: 1 })
    await download(token)
    for (const line of logs) {
      expect(line).toMatch(/^\[claude-watcher\]\[remote\] code=[a-z_]+( [a-z]+=[a-z_]+)*$/)
      for (const secret of [NAME, encodeURIComponent(NAME), path, dir, token, ID]) {
        expect(line).not.toContain(secret)
      }
    }
  })
})
