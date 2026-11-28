// The per-request deadline is cancelled when the request's socket is gone, not only when its body
// has been read: a refused request (403, 404, 401) whose socket closed mid-body, or a client that
// aborts mid-body, must not leave a timer holding req/res, log a false `request_timeout`, or
// destroy a dead socket. A still-open socket stays under the timer (remoteFiles.test.ts cuts it).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { connect as netConnect } from 'node:net'
import { join } from 'node:path'
import { createRemoteServer, type RemoteServer } from './remoteServer'
import { createRemoteStore } from './remoteStore'
import { createPairing } from './pairing'

// An odd value no other timer uses, so the spy sees only the deadline timers.
const DEADLINE_MS = 777
const realSet = globalThis.setTimeout
const realClear = globalThis.clearTimeout
let pending: Set<unknown>
let dir: string
let server: RemoteServer | null
let port: number
let logs: string[]

beforeEach(() => {
  pending = new Set()
  globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => {
    if (ms !== DEADLINE_MS) return realSet(fn, ms, ...rest)
    const t = realSet(() => {
      pending.delete(t)
      fn()
    }, ms)
    pending.add(t)
    return t
  }) as typeof setTimeout
  globalThis.clearTimeout = ((t: NodeJS.Timeout) => {
    pending.delete(t)
    return realClear(t)
  }) as typeof clearTimeout
  dir = mkdtempSync(join(tmpdir(), 'remote-deadline-'))
  logs = []
  port = 0
  server = createRemoteServer({
    host: '127.0.0.1',
    port: 0,
    store: createRemoteStore({ dir, log: () => {} }),
    pairing: createPairing({ now: Date.now }),
    now: Date.now,
    onListening: (p) => void (port = p),
    log: (l) => void logs.push(l),
    requestTimeoutMs: DEADLINE_MS,
    fileRequestTimeoutMs: DEADLINE_MS,
    files: {
      uploads: { save: () => new Promise(() => {}) },
      offers: { open: () => ({ ok: false, code: 'offer_not_found' }) },
      sessionIdForTerminal: () => 's'
    } as never
  })
})
afterEach(() => {
  server?.close()
  globalThis.setTimeout = realSet
  globalThis.clearTimeout = realClear
  rmSync(dir, { recursive: true, force: true })
})

const wait = (ms: number): Promise<void> => new Promise((r) => realSet(r, ms))

/** Sends the head and part of a body, then (optionally) destroys the socket itself. */
async function partial(head: string, clientAborts: boolean): Promise<void> {
  while (port === 0) await wait(5)
  await new Promise<void>((resolve) => {
    const socket = netConnect(port, '127.0.0.1')
    socket.on('error', () => {})
    socket.on('data', () => {})
    socket.on('close', () => resolve())
    socket.write(`${head}Host: x\r\nContent-Length: 1000000\r\n\r\nabc`)
    if (clientAborts) realSet(() => socket.destroy(), 50)
  })
  await wait(50)
}

describe('request deadline when the socket is gone', () => {
  const heads = [
    'POST /v1/remote/pair HTTP/1.1\r\nOrigin: https://evil.example\r\n',
    'POST /nope HTTP/1.1\r\n',
    'POST /v1/remote/files?terminal=t HTTP/1.1\r\n'
  ]

  it('a refused request whose socket the server closed leaves no timer', async () => {
    for (const head of heads) await partial(head, false)
    expect(pending.size).toBe(0)
    expect(logs).not.toContain('[claude-watcher][remote] code=request_timeout')
  })

  it('a client that aborts mid-body leaves no timer and no request_timeout line', async () => {
    for (const head of heads) await partial(head, true)
    expect(pending.size).toBe(0)
    await wait(DEADLINE_MS + 100)
    expect(logs).not.toContain('[claude-watcher][remote] code=request_timeout')
  })
})
