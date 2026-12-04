// `wireRemote`'s `sessionDeps` seam (spec 2026-11-25 §5, §7): the per-socket session is attached to
// each accepted socket, built once at the first connection, and `hello` stamps `lastSeenAt` and
// pushes the state. Not ready (null): the socket is closed 1013. Real store, real server.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { WebSocket } from 'ws'
import { CH } from '../../shared/ipc/contract'
import type { RemoteState } from '../../shared/schemas/remote'
import type { TrustedIpc } from '../ipc/trustedIpc'
import { makeFakeContext } from '../api/testSupport'
import { remoteCommands } from './commands'
import { makeFakeHub, makeFakeTerminals } from './test/testRemote'
import { wireRemote, type RemoteWiring } from './wireRemote'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'

type Handler = (event: unknown, raw?: unknown) => unknown
let dir: string
let handlers: Map<string, Handler>
let pushed: RemoteState[]
let wiring: RemoteWiring | null
let sockets: WebSocket[]

function wire(sessionDeps: NonNullable<Parameters<typeof wireRemote>[0]['sessionDeps']>): void {
  handlers = new Map()
  const ipc = { handle: (c: string, h: Handler) => handlers.set(c, h), on: () => {} }
  wiring = wireRemote({
    dir,
    ipc: ipc as unknown as TrustedIpc,
    push: (s) => void pushed.push(s),
    report: () => {},
    smoke: false,
    profile: 'e2e',
    port: 0,
    log: () => {},
    sessionDeps
  })
}
const call = (channel: string, arg?: unknown): unknown => handlers.get(channel)?.({}, arg)

async function connected(): Promise<WebSocket> {
  call(CH.remoteSetEnabled, { enabled: true })
  for (let i = 0; i < 200; i++) {
    if ((call(CH.remoteState) as RemoteState).health === 'listening') break
    await new Promise((r) => setTimeout(r, 5))
  }
  const offer = call(CH.remotePairStart) as { port: number; code: string }
  const token = await new Promise<string>((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: offer.port, method: 'POST', path: '/v1/remote/pair' },
      (res) => {
        let text = ''
        res.on('data', (c: Buffer) => (text += c.toString()))
        res.on('end', () => resolve((JSON.parse(text) as { token: string }).token))
      }
    )
    req.on('error', reject)
    req.end(JSON.stringify({ code: offer.code, deviceName: 'Pixel' }))
  })
  const ws = new WebSocket(`ws://127.0.0.1:${offer.port}/v1/remote`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  sockets.push(ws)
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve())
    ws.on('error', reject)
  })
  return ws
}

const deps = (): ReturnType<NonNullable<Parameters<typeof wireRemote>[0]['sessionDeps']>> => ({
  hub: makeFakeHub(),
  terminals: makeFakeTerminals(),
  commands: remoteCommands,
  context: makeFakeContext().ctx,
  appVersion: '9.9.9'
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wire-remote-session-'))
  pushed = []
  sockets = []
  wiring = null
})
afterEach(() => {
  for (const s of sockets) s.terminate()
  wiring?.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('wireRemote sessionDeps', () => {
  it('a connected phone that says hello gets welcome with the app version, and the state is pushed', async () => {
    wire(deps)
    const ws = await connected()
    const frames: Array<{ type: string; appVersion?: string }> = []
    ws.on('message', (d) => frames.push(JSON.parse(d.toString())))
    const before = pushed.length
    ws.send(JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' }))
    await new Promise((r) => setTimeout(r, 80))
    expect(frames.find((f) => f.type === 'welcome')?.appVersion).toBe('9.9.9')
    expect(pushed.length).toBeGreaterThan(before)
  })

  it('collaborators that are not ready close the socket with 1013', async () => {
    wire(() => null)
    const ws = await connected()
    const code = await new Promise<number>((resolve) => ws.on('close', (c) => resolve(c)))
    expect(code).toBe(1013)
  })

  it('collaborators that throw (a store not ready) close the socket with 1013, and the next connection retries', async () => {
    let ready = false
    wire(() => {
      if (!ready) throw new Error('templates store not initialized')
      return deps()
    })
    const first = await connected()
    expect(await new Promise<number>((resolve) => first.on('close', (c) => resolve(c)))).toBe(1013)
    ready = true
    const second = await connected()
    const frames: Array<{ type: string }> = []
    second.on('message', (d) => frames.push(JSON.parse(d.toString())))
    second.send(
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    )
    await new Promise((r) => setTimeout(r, 80))
    expect(frames.some((f) => f.type === 'welcome')).toBe(true)
  })
})
