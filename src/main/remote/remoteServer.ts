// The remote server (spec 2026-11-25 §5, §6): a `node:http` server with `ws` on the Tailscale
// address, for the owner's paired phone. NO `electron` import (layers guard): the store, the
// pairing and the bind address are injected.
//
// REQUEST ORDER, for every request (T-P5):
//   1. an `Origin` header → 403 (a browser page; the phone sends none). Before anything else,
//      for a pairing POST and an upgrade alike.
//   2. `POST /v1/remote/pair` (no token) → pairing; or a WebSocket upgrade or a file route
//      (`/v1/remote/files…`, `remoteFiles.ts`, only when `files` is passed), which need
//      `Authorization: Bearer <device token>` (401 otherwise, a missing, wrong or revoked token and
//      a missing device all answer the same).
//   3. an upgrade on any other path → 404. Any other plain request → 404.
//
// This file is the TRANSPORT only: auth, `maxPayload`, the desktop's WebSocket ping every 20 s,
// the stale close (no frame and no pong for 45 s) and the revoke-close. What a frame means (the
// JSON protocol, the per-socket session) is `attach`'s business: `remoteSession.ts`, wired in
// `wireRemote.ts`.
//
// Keepalive: MAIN pings (a control frame); the phone's WebSocket library pongs by itself, so it
// works while the phone's CPU sleeps. Any frame or pong resets the stale timer.
//
// NEVER-LOG-THE-VALUE: only `code=` lines — never a token, a pairing code, a device name or a
// frame.
// [.claude/rules/zod-boundaries.md; src/main/api/apiServer.ts]
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { randomBytes } from 'node:crypto'
import { WebSocketServer, type WebSocket } from 'ws'
import { z } from 'zod'
import { REMOTE_FILES_PATH } from '../../shared/remote/files'
import { apiHeaders } from '../api/apiServer'
import {
  bearerToken,
  digestBuffersEqual,
  hasOriginHeader,
  sha256Digest
} from '../net/requestGuards'
import type { Pairing } from './pairing'
import { handleDownload, handleUpload, writeRemoteError, type RemoteFilesDeps } from './remoteFiles'
import type { RemoteDevice, RemoteStore } from './remoteStore'
import {
  CLOSE_REVOKED,
  REMOTE_MAX_PAYLOAD,
  REMOTE_PAIR_MAX_BODY_BYTES,
  REMOTE_FILE_TIMEOUT_MS,
  REMOTE_PAIR_PATH,
  REMOTE_PING_MS,
  REMOTE_REQUEST_TIMEOUT_MS,
  REMOTE_SECRET_BYTES,
  REMOTE_STALE_MS,
  REMOTE_WS_PATH
} from './remoteContract'

const LOG = '[claude-watcher][remote]'
/** Sent with every refusal that leaves the body unread: the socket ends after the answer, so a
 *  refused peer never keeps a keep-alive connection. */
const CLOSE = { Connection: 'close' }

/** `POST /v1/remote/pair` body: exactly a code and the phone's name for itself. */
const PairBodySchema = z
  .object({ code: z.string().min(1).max(256), deviceName: z.string().min(1).max(64) })
  .strict()

export interface RemoteServerOptions {
  host: string
  port: number
  /** Read on every request: a revoke or a new pairing takes effect on the next one. */
  store: Pick<RemoteStore, 'get' | 'setDevice' | 'touchLastSeen'>
  pairing: Pick<Pairing, 'claim'>
  now: () => number
  /** Called with each accepted socket (after the lastSeenAt stamp). The per-socket session
   *  (`remoteSession.ts`) plugs in here; with none, a socket only keeps alive. */
  attach?: (socket: WebSocket, device: { id: string; name: string }) => void
  /** The file routes' stores; with none, `/v1/remote/files…` is 404 like any other path. */
  files?: RemoteFilesDeps
  /** The device or its last contact changed: main pushes the remote state. */
  onDeviceChange?: () => void
  /** The bound port and the address the socket really bound (T-P4: a test proves it is `host`, not every interface). */
  onListening?: (port: number, address: string) => void
  /** A bind/server error, errno CODE only (the lifecycle marks itself stopped and retries). */
  onError?: (errno: string) => void
  log?: (message: string) => void
  /** Injected for determinism (the device token and id); defaults to `crypto.randomBytes`. */
  random?: (size: number) => Buffer
  /** Test knobs; default to the Constants (20 s ping, 45 s stale, 300 s per request, 30 min per
   *  authenticated file request). */
  pingMs?: number
  staleMs?: number
  requestTimeoutMs?: number
  fileRequestTimeoutMs?: number
}

export interface RemoteServer {
  close(): void
  /** Delete the paired device and close its sockets with 4401, before this returns. Throws
   *  `store_write_failed` (changing nothing) when the disk refuses the delete. */
  revoke(): void
  /** Open sockets (tests, diagnostics). */
  connections(): number
}

export function createRemoteServer(options: RemoteServerOptions): RemoteServer {
  const log = options.log ?? ((m: string): void => console.warn(m))
  const random = options.random ?? randomBytes
  const pingMs = options.pingMs ?? REMOTE_PING_MS
  const staleMs = options.staleMs ?? REMOTE_STALE_MS
  const requestTimeoutMs = options.requestTimeoutMs ?? REMOTE_REQUEST_TIMEOUT_MS
  const fileRequestTimeoutMs = options.fileRequestTimeoutMs ?? REMOTE_FILE_TIMEOUT_MS
  const sockets = new Set<WebSocket>()
  const wss = new WebSocketServer({ noServer: true, maxPayload: REMOTE_MAX_PAYLOAD })

  const writeError = writeRemoteError

  /** The refusal of an upgrade: a bare HTTP answer on the raw socket, then it is destroyed. */
  function refuseUpgrade(socket: Duplex, status: number, reason: string): void {
    const headers = apiHeaders('text/plain')
    const lines = Object.entries(headers).map(([k, v]) => `${k}: ${v}`)
    socket.end(
      `HTTP/1.1 ${status} ${reason}\r\n${lines.join('\r\n')}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`
    )
  }

  /** The paired device when `header` carries its token, else null. */
  function tokenOk(header: string | undefined): RemoteDevice | null {
    const device = options.store.get().device
    const given = bearerToken(header)
    if (device === null || given === null) return null
    const stored = Buffer.from(device.tokenSha256, 'hex')
    return digestBuffersEqual(sha256Digest(given), stored) ? device : null
  }

  function closeAll(code: number): void {
    for (const socket of [...sockets]) {
      sockets.delete(socket)
      // `close()` only moves the socket to CLOSING, and `ws` keeps emitting 'message' there: a
      // frame the phone sent before it saw the close would still reach `attach`'s listener. Drop
      // every message listener first, so nothing a closed-out device sends is acted on (T-P1).
      socket.removeAllListeners('message')
      socket.close(code)
    }
  }

  function readBody(req: IncomingMessage): Promise<string | null> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = []
      let total = 0
      let done = false
      req.on('data', (chunk: Buffer) => {
        if (done) return
        total += chunk.length
        if (total > REMOTE_PAIR_MAX_BODY_BYTES) {
          done = true
          resolve(null)
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        if (!done) resolve(Buffer.concat(chunks).toString('utf8'))
      })
      req.on('error', () => resolve(null))
    })
  }

  async function pair(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const text = await readBody(req)
    if (text === null) {
      writeError(res, 400, 'body_too_large', CLOSE)
      return
    }
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      raw = undefined // value-free: a SyntaxError message embeds a window of the body
    }
    const body = PairBodySchema.safeParse(raw)
    if (!body.success) {
      writeError(res, 400, 'invalid_request')
      return
    }
    // A wrong, used and expired code are the same answer: the caller learns nothing.
    if (options.pairing.claim(body.data.code) !== 'ok') {
      log(`${LOG} code=pair_code_invalid`)
      writeError(res, 401, 'pair_code_invalid')
      return
    }
    const token = random(REMOTE_SECRET_BYTES).toString('hex')
    const now = options.now()
    try {
      options.store.setDevice({
        id: random(16).toString('hex'),
        name: body.data.deviceName,
        tokenSha256: sha256Digest(token).toString('hex'),
        pairedAt: now,
        lastSeenAt: now
      })
    } catch {
      // The disk refused: no device was stored, so no token is handed out.
      writeError(res, 500, 'internal')
      return
    }
    // One device at a time: the old device's sockets end now.
    closeAll(CLOSE_REVOKED)
    log(`${LOG} code=paired`)
    options.onDeviceChange?.()
    res.writeHead(200, apiHeaders('application/json'))
    res.end(JSON.stringify({ token }))
  }

  /** The request must arrive in full within `ms`, or it is answered 408 and its socket closed.
   *  Returns the cancel, so an authenticated file route can swap in its longer deadline. */
  function deadline(req: IncomingMessage, res: ServerResponse, ms: number): () => void {
    const timer = setTimeout(() => {
      if (req.complete) return
      log(`${LOG} code=request_timeout`)
      if (res.headersSent) req.socket.destroy()
      else writeRemoteError(res, 408, 'request_timeout', CLOSE)
    }, ms)
    const socket = req.socket
    const cancel = (): void => {
      clearTimeout(timer)
      socket.removeListener('close', cancel)
    }
    // Runs until the REQUEST is read, not the response: an answered request whose body still
    // trickles in is cut here.
    timer.unref()
    req.once('end', cancel)
    req.once('close', cancel)
    // A refused request whose socket closed before its body was read fires neither of those (the
    // server closed after a 403/404/401, or the client aborted; `res` 'close' comes at finish, with
    // the socket still open): the timer would hold req/res, log a false `request_timeout` and
    // destroy a dead socket. While the socket is alive the timer stays, so an answered request
    // that still trickles is cut.
    socket.once('close', cancel)
    return cancel
  }

  const server = createServer((req, res) => {
    const cancelDeadline = deadline(req, res, requestTimeoutMs)
    // 1. Origin: a browser page. Before the body is read.
    if (hasOriginHeader(req.headers)) {
      log(`${LOG} code=origin_rejected`)
      writeError(res, 403, 'forbidden', CLOSE)
      req.resume()
      return
    }
    const path = (req.url ?? '/').split('?')[0] ?? '/'
    // 2. Pairing, the one request that needs no token.
    if (req.method === 'POST' && path === REMOTE_PAIR_PATH) {
      pair(req, res).catch(() => {
        log(`${LOG} code=pair_failed`)
        if (!res.writableEnded) writeError(res, 500, 'internal')
      })
      return
    }
    // 3. The file routes: the device token, then the route.
    const files = options.files
    if (
      files !== undefined &&
      (path === REMOTE_FILES_PATH || path.startsWith(`${REMOTE_FILES_PATH}/`))
    ) {
      fileRoute(req, res, path, files, cancelDeadline)
      return
    }
    // 4. Everything else.
    writeError(res, 404, 'not_found', CLOSE)
    req.resume()
  })
  // Node's own whole-request deadline is one value for every request, and a 50 MB upload on a slow
  // link needs far more than an unauthenticated peer should get. So it is off, and `deadline`
  // enforces the same 300 s per request; only an authenticated file route gets longer. Node's
  // `headersTimeout` still applies.
  server.requestTimeout = 0

  function fileRoute(
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
    files: RemoteFilesDeps,
    cancelDeadline: () => void
  ): void {
    // The connection closes after a refusal, so an unread upload body is never drained.
    if (tokenOk(req.headers.authorization) === null) {
      writeRemoteError(res, 401, 'unauthorized', CLOSE)
      return
    }
    cancelDeadline()
    deadline(req, res, fileRequestTimeoutMs)
    const failed = (): void => {
      log(`${LOG} code=files_route_failed`)
      writeError(res, 500, 'internal')
    }
    if (req.method === 'POST' && path === REMOTE_FILES_PATH) {
      handleUpload(req, res, files, log).catch(failed)
      return
    }
    if (req.method === 'GET' && path.startsWith(`${REMOTE_FILES_PATH}/`)) {
      handleDownload(req, res, path.slice(REMOTE_FILES_PATH.length + 1), files, log).catch(failed)
      return
    }
    writeRemoteError(res, 404, 'not_found', CLOSE)
  }

  server.on('upgrade', (req, socket: Duplex, head) => {
    socket.on('error', () => log(`${LOG} code=socket_error`))
    if (hasOriginHeader(req.headers)) {
      log(`${LOG} code=origin_rejected`)
      refuseUpgrade(socket, 403, 'Forbidden')
      return
    }
    const device = tokenOk(req.headers.authorization)
    if (device === null) {
      refuseUpgrade(socket, 401, 'Unauthorized')
      return
    }
    if ((req.url ?? '/').split('?')[0] !== REMOTE_WS_PATH) {
      refuseUpgrade(socket, 404, 'Not Found')
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => accept(ws, device))
  })

  function accept(ws: WebSocket, device: RemoteDevice): void {
    sockets.add(ws)
    let stale: NodeJS.Timeout | null = null
    const resetStale = (): void => {
      if (stale !== null) clearTimeout(stale)
      stale = setTimeout(() => {
        log(`${LOG} code=stale_close`)
        ws.terminate()
      }, staleMs)
    }
    resetStale()
    const ping = setInterval(() => {
      if (ws.readyState === ws.OPEN) ws.ping()
    }, pingMs)
    ws.on('message', resetStale)
    ws.on('pong', resetStale)
    ws.on('close', () => {
      sockets.delete(ws)
      clearInterval(ping)
      if (stale !== null) clearTimeout(stale)
    })
    // A frame past `maxPayload` closes the socket (1009) and surfaces here; nothing to say.
    ws.on('error', () => log(`${LOG} code=socket_error`))
    options.store.touchLastSeen(options.now())
    options.onDeviceChange?.()
    options.attach?.(ws, { id: device.id, name: device.name })
  }

  server.on('error', (err: NodeJS.ErrnoException) => {
    log(`${LOG} code=listen_failed errno=${err.code ?? 'unknown'}`)
    options.onError?.(err.code ?? 'unknown')
  })
  server.listen(options.port, options.host, () => {
    const addr = server.address()
    const bound = typeof addr === 'object' && addr !== null ? addr : null
    options.onListening?.(bound?.port ?? options.port, bound?.address ?? options.host)
  })

  return {
    close() {
      closeAll(1001)
      wss.close()
      server.close()
      server.closeAllConnections()
    },
    revoke() {
      // Delete FIRST: a delete the disk refuses throws here and changes nothing, so the phone is
      // never told it was revoked while the device is still stored.
      options.store.setDevice(null)
      closeAll(CLOSE_REVOKED)
      log(`${LOG} code=revoked`)
      options.onDeviceChange?.()
    },
    connections: () => sockets.size
  }
}
