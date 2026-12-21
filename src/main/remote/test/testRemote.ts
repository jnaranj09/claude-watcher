// The remote server for tests: the REAL `createRemoteServer` (127.0.0.1, port 0) with the REAL
// per-socket session, a real `ws` client that is already paired and said `hello`. The hub, the
// terminal manager and the command context are fakes the test passes in.
//
// NOT a `.test.ts` on purpose (the `api/testSupport.ts` precedent): a test file is not importable
// from another test file, and this is shared by every command test and the session tests.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { WebSocket } from 'ws'
import { PROTOCOL_VERSION, type MainFrame, type PhoneFrame } from '../../../shared/remote/protocol'
import type { ApiContext } from '../../api/registry'
import { createPairing } from '../pairing'
import { createRemoteServer, type RemoteServer } from '../remoteServer'
import { createRemoteStore } from '../remoteStore'
import { createRemoteSessions, type RemoteSessionDeps } from '../remoteSession'
import { remoteCommands } from '../commands'

export type FakeHub = RemoteSessionDeps['hub']
export type FakeTerminals = RemoteSessionDeps['terminals']

export function makeFakeHub(over: Partial<FakeHub> = {}): FakeHub {
  return {
    remoteSessions: () => [],
    onBoardEvent: () => () => undefined,
    onRaised: () => () => undefined,
    onReminded: () => () => undefined,
    onTranscriptGrow: () => () => undefined,
    setRemoteViewer: () => undefined,
    terminalIdFor: () => null,
    sessionIdForTerminal: () => null,
    ...over
  }
}

export function makeFakeTerminals(over: Partial<FakeTerminals> = {}): FakeTerminals {
  return {
    attachSink: () => true,
    detach: () => undefined,
    pollSinks: () => undefined,
    has: () => false,
    sizeOwnerOf: () => null,
    input: () => false,
    ...over
  }
}

export interface TestRemote {
  /** Send one phone frame (any object: a test may send a bad one). */
  send(frame: unknown): void
  sendRaw(text: string): void
  /** The next main frame of `type` (frames of other types are kept for later calls). */
  next<T extends MainFrame['type']>(
    type: T,
    timeoutMs?: number
  ): Promise<Extract<MainFrame, { type: T }>>
  /** Every main frame received so far, in order. */
  frames(): MainFrame[]
  /** `rpc` and wait for its `rpc.result`. */
  rpc(
    command: string,
    input?: { params?: unknown; query?: unknown; body?: unknown }
  ): Promise<Extract<MainFrame, { type: 'rpc.result' }>>
  ws: WebSocket
  server: RemoteServer
  closed: Promise<number>
  /** Resolves at the close of the whole rig. */
  stop(): void
}

export async function startTestRemote(opts: {
  context: ApiContext
  hub?: FakeHub
  terminals?: FakeTerminals
  hello?: boolean
  pollMs?: number
  staleMs?: number
  /** Default: the real `remoteCommands`. */
  commands?: RemoteSessionDeps['commands']
  /** The session's log lines (default: dropped). */
  log?: (message: string) => void
  /** The offer list the session pushes (default: none, no `files.offers` frames). */
  offers?: RemoteSessionDeps['offers']
}): Promise<TestRemote> {
  const dir = mkdtempSync(join(tmpdir(), 'test-remote-'))
  const store = createRemoteStore({ dir, log: () => undefined })
  const pairing = createPairing({ now: Date.now })
  let port = 0
  const server = createRemoteServer({
    host: '127.0.0.1',
    port: 0,
    store,
    pairing,
    now: Date.now,
    onListening: (p) => void (port = p),
    log: () => undefined,
    ...(opts.staleMs !== undefined ? { staleMs: opts.staleMs } : {}),
    attach: createRemoteSessions({
      hub: opts.hub ?? makeFakeHub(),
      terminals: opts.terminals ?? makeFakeTerminals(),
      commands: opts.commands ?? remoteCommands,
      context: opts.context,
      appVersion: 'test',
      log: opts.log ?? (() => undefined),
      ...(opts.offers !== undefined ? { offers: opts.offers } : {}),
      ...(opts.pollMs !== undefined ? { pollMs: opts.pollMs } : {})
    })
  })
  while (port === 0) await new Promise((r) => setTimeout(r, 2))

  const { code } = pairing.start()
  const token = await new Promise<string>((resolve, reject) => {
    const body = JSON.stringify({ code, deviceName: 'Pixel' })
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/v1/remote/pair',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
      },
      (res) => {
        let text = ''
        res.on('data', (c: Buffer) => (text += c.toString()))
        res.on('end', () => resolve((JSON.parse(text) as { token: string }).token))
      }
    )
    req.on('error', reject)
    req.end(body)
  })

  const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/remote`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  const received: MainFrame[] = []
  const waiting: Array<() => void> = []
  ws.on('message', (data) => {
    received.push(JSON.parse(data.toString()) as MainFrame)
    for (const w of waiting.splice(0)) w()
  })
  const closed = new Promise<number>((resolve) => ws.on('close', (c) => resolve(c)))
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve())
    ws.on('error', reject)
  })

  const taken = new Set<number>()
  function next<T extends MainFrame['type']>(
    type: T,
    timeoutMs = 2000
  ): Promise<Extract<MainFrame, { type: T }>> {
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error(`no ${type} frame`)), timeoutMs)
      const look = (): void => {
        const i = received.findIndex((f, idx) => f.type === type && !taken.has(idx))
        if (i >= 0) {
          taken.add(i)
          clearTimeout(deadline)
          resolve(received[i] as Extract<MainFrame, { type: T }>)
          return
        }
        waiting.push(look)
      }
      look()
    })
  }

  const rig: TestRemote = {
    send: (frame) => ws.send(JSON.stringify(frame)),
    sendRaw: (text) => ws.send(text),
    next,
    frames: () => [...received],
    async rpc(command, input = {}) {
      const id = `r${Math.random().toString(36).slice(2)}`
      const frame: PhoneFrame = { type: 'rpc', id, command, input: input as never }
      rig.send(frame)
      for (;;) {
        const r = await next('rpc.result')
        if (r.id === id) return r
      }
    },
    ws,
    server,
    closed,
    stop() {
      ws.terminate()
      server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
  if (opts.hello !== false) {
    rig.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'phone' })
    await next('welcome')
    await next('state.snapshot')
  }
  return rig
}

/** A socket that is not one: records what is sent, lets a test set `bufferedAmount` and deliver
 *  frames. For the session tests that need a number a real socket will not give on demand. */
export interface FakeSocket {
  readonly OPEN: number
  readyState: number
  bufferedAmount: number
  sent: string[]
  closedWith: number | null
  send(data: string): void
  close(code?: number): void
  on(event: 'message', cb: (data: Buffer, isBinary: boolean) => void): FakeSocket
  on(event: 'close', cb: () => void): FakeSocket
  /** Deliver a text frame as the phone. */
  deliver(text: string, isBinary?: boolean): void
  /** The socket closed (the transport's close, a stale close, the phone leaving). */
  emitClose(): void
  /** The frames sent so far, parsed. */
  frames(): MainFrame[]
}

export function makeFakeSocket(): FakeSocket {
  const messageCbs: Array<(data: Buffer, isBinary: boolean) => void> = []
  const closeCbs: Array<() => void> = []
  const socket: FakeSocket = {
    OPEN: 1,
    readyState: 1,
    bufferedAmount: 0,
    sent: [],
    closedWith: null,
    send: (data) => void socket.sent.push(data),
    close: (code) => {
      socket.closedWith = code ?? 1000
    },
    on(event: 'message' | 'close', cb: never) {
      if (event === 'message') messageCbs.push(cb)
      else closeCbs.push(cb)
      return socket
    },
    deliver: (text, isBinary = false) => {
      for (const cb of messageCbs) cb(Buffer.from(text), isBinary)
    },
    emitClose: () => {
      socket.readyState = 3
      for (const cb of closeCbs) cb()
    },
    frames: () => socket.sent.map((s) => JSON.parse(s) as MainFrame)
  }
  return socket
}
