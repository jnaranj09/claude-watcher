// The seam index.ts calls once (spec 2026-11-25 §5): store + pairing + lifecycle + server + the
// four IPC channels, with the state pushed on every change. Real store (tmp dir) and real server
// on the e2e bind (127.0.0.1, port 0).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { CH } from '../../shared/ipc/contract'
import { RemoteStateSchema, type RemoteState } from '../../shared/schemas/remote'
import type { TrustedIpc } from '../ipc/trustedIpc'
import { REMOTE_FILENAME } from './remoteStore'
import { wireRemote, type RemoteWiring } from './wireRemote'

type Handler = (event: unknown, raw?: unknown) => unknown

let dir: string
let pushed: RemoteState[]
let handlers: Map<string, Handler>
let wiring: RemoteWiring | null

function wire(over: Partial<Parameters<typeof wireRemote>[0]> = {}): RemoteWiring {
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
    ...over
  })
  return wiring
}

/** The bind reports on the server's `listening` event, a tick after `apply`. */
async function listening(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if ((call(CH.remoteState) as RemoteState).health === 'listening') return
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('never listening')
}

const call = (channel: string, arg?: unknown): unknown => handlers.get(channel)?.({}, arg)

function post(
  port: number,
  path: string,
  body: unknown
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path }, (res) => {
      let text = ''
      res.on('data', (c: Buffer) => (text += c.toString()))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
    })
    req.on('error', reject)
    req.end(JSON.stringify(body))
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wire-remote-'))
  pushed = []
  wiring = null
})
afterEach(() => {
  wiring?.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('wireRemote', () => {
  it('registers the four channels and starts off', () => {
    wire()
    expect(call(CH.remoteState)).toEqual({ health: 'off', device: null })
    expect([...handlers.keys()].sort()).toEqual(
      [CH.remoteState, CH.remoteSetEnabled, CH.remotePairStart, CH.remoteRevoke].sort()
    )
  })

  it('under SMOKE it registers nothing and applyStored does nothing', () => {
    writeFileSync(
      join(dir, REMOTE_FILENAME),
      JSON.stringify({ version: 1, enabled: true, port: null, device: null })
    )
    const w = wire({ smoke: true })
    w.applyStored()
    expect(handlers.size).toBe(0)
    expect(pushed).toEqual([])
  })

  it('applyStored starts the server when the stored switch is on, and pushes every state', async () => {
    writeFileSync(
      join(dir, REMOTE_FILENAME),
      JSON.stringify({ version: 1, enabled: true, port: null, device: null })
    )
    wire().applyStored()
    await listening()
    expect(pushed.map((s) => s.health)).toEqual(['starting', 'listening'])
    for (const s of pushed) expect(RemoteStateSchema.safeParse(s).success).toBe(true)
  })

  it('applyStored with the switch off leaves it off and binds nothing', () => {
    wire().applyStored()
    expect((call(CH.remoteState) as RemoteState).health).toBe('off')
  })

  it('set-enabled persists the switch, starts and stops the server', async () => {
    wire()
    const on = call(CH.remoteSetEnabled, { enabled: true }) as RemoteState
    expect(on.health).toBe('starting')
    await listening()
    expect(JSON.parse(readFileSync(join(dir, REMOTE_FILENAME), 'utf8')).enabled).toBe(true)
    const off = call(CH.remoteSetEnabled, { enabled: false }) as RemoteState
    expect(off.health).toBe('off')
  })

  it('pair-start refuses while nothing is bound', () => {
    wire()
    expect(call(CH.remotePairStart)).toEqual({ ok: false, code: 'remote_not_listening' })
  })

  it('pair-start offers host, port and a code that claims once, and the device shows in the state', async () => {
    wire()
    call(CH.remoteSetEnabled, { enabled: true })
    await listening()
    const offer = call(CH.remotePairStart) as {
      ok: true
      host: string
      port: number
      code: string
      expiresAt: number
    }
    expect(offer.ok).toBe(true)
    expect(offer.host).toBe('127.0.0.1')
    expect(offer.code).toMatch(/^[0-9a-f]{64}$/)
    expect(offer.expiresAt).toBeGreaterThan(Date.now())
    const claimed = await post(offer.port, '/v1/remote/pair', {
      code: offer.code,
      deviceName: 'Pixel'
    })
    expect(claimed.status).toBe(200)
    const state = call(CH.remoteState) as RemoteState
    expect(state.device?.name).toBe('Pixel')
    expect(pushed.at(-1)?.device?.name).toBe('Pixel')
    expect(
      (await post(offer.port, '/v1/remote/pair', { code: offer.code, deviceName: 'again' })).status
    ).toBe(401)
  })

  it('revoke deletes the device and pushes, with the server on or off', async () => {
    wire()
    call(CH.remoteSetEnabled, { enabled: true })
    await listening()
    const offer = call(CH.remotePairStart) as { port: number; code: string }
    await post(offer.port, '/v1/remote/pair', { code: offer.code, deviceName: 'Pixel' })
    call(CH.remoteRevoke)
    expect((call(CH.remoteState) as RemoteState).device).toBeNull()
    expect(pushed.at(-1)?.device).toBeNull()
    call(CH.remoteSetEnabled, { enabled: false })
    call(CH.remoteRevoke) // no device, no server: nothing to do, no throw
  })

  it('enabled() reads the stored switch, not whether the server listens', async () => {
    writeFileSync(
      join(dir, REMOTE_FILENAME),
      JSON.stringify({ version: 1, enabled: true, port: null, device: null })
    )
    const w = wire()
    // stored on, nothing applied yet: still on
    expect(w.enabled()).toBe(true)
    call(CH.remoteSetEnabled, { enabled: false })
    expect(w.enabled()).toBe(false)
    call(CH.remoteSetEnabled, { enabled: true })
    await listening()
    expect(w.enabled()).toBe(true)
  })

  it('paired() is true while a device is stored, false after a revoke', async () => {
    const w = wire()
    expect(w.paired()).toBe(false)
    call(CH.remoteSetEnabled, { enabled: true })
    await listening()
    const offer = call(CH.remotePairStart) as { port: number; code: string }
    await post(offer.port, '/v1/remote/pair', { code: offer.code, deviceName: 'Pixel' })
    expect(w.paired()).toBe(true)
    // the switch off keeps the device: still paired
    call(CH.remoteSetEnabled, { enabled: false })
    expect(w.paired()).toBe(true)
    call(CH.remoteRevoke)
    expect(w.paired()).toBe(false)
  })

  it('under SMOKE both getters are false', () => {
    writeFileSync(
      join(dir, REMOTE_FILENAME),
      JSON.stringify({ version: 1, enabled: true, port: null, device: null })
    )
    const w = wire({ smoke: true })
    expect(w.enabled()).toBe(false)
    expect(w.paired()).toBe(false)
  })

  it('a switch the disk refuses throws and changes nothing', () => {
    wire()
    rmSync(dir, { recursive: true, force: true })
    expect(() => call(CH.remoteSetEnabled, { enabled: true })).toThrow('store_write_failed')
    expect((call(CH.remoteState) as RemoteState).health).toBe('off')
  })
})
