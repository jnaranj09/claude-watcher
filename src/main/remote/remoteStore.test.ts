import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRemoteStore, REMOTE_FILENAME, type RemoteDevice } from './remoteStore'

let dir: string
let reports: string[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remote-store-'))
  reports = []
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const open = (): ReturnType<typeof createRemoteStore> =>
  createRemoteStore({ dir, report: (c) => void reports.push(c), log: () => {} })

const device = (over: Partial<RemoteDevice> = {}): RemoteDevice => ({
  id: 'd1',
  name: 'Pixel',
  tokenSha256: 'a'.repeat(64),
  pairedAt: 10,
  lastSeenAt: 10,
  ...over
})

const file = (): string => join(dir, REMOTE_FILENAME)

describe('createRemoteStore', () => {
  it('starts off, on the profile port, with no device, and writes nothing until a change', () => {
    const s = open()
    expect(s.get()).toEqual({ version: 1, enabled: false, port: null, device: null })
    expect(() => statSync(file())).toThrow()
  })

  it('stores only the token sha256, file mode 0600', () => {
    const s = open()
    s.setDevice(device())
    const raw = readFileSync(file(), 'utf8')
    expect(JSON.parse(raw).device.tokenSha256).toBe('a'.repeat(64))
    expect(Object.keys(JSON.parse(raw).device).sort()).toEqual([
      'id',
      'lastSeenAt',
      'name',
      'pairedAt',
      'tokenSha256'
    ])
    expect(statSync(file()).mode & 0o777).toBe(0o600)
  })

  it('tightens a loose-moded file it rewrites to 0600', () => {
    writeFileSync(file(), JSON.stringify({ version: 1, enabled: false, port: null, device: null }))
    chmodSync(file(), 0o644)
    open().setEnabled(true)
    expect(statSync(file()).mode & 0o777).toBe(0o600)
  })

  it('keeps enabled and the device across a restart', () => {
    const a = open()
    a.setEnabled(true)
    a.setDevice(device())
    a.touchLastSeen(99)
    expect(open().get()).toEqual({
      version: 1,
      enabled: true,
      port: null,
      device: device({ lastSeenAt: 99 })
    })
  })

  it('a corrupt or foreign-shaped file starts empty and reports corrupt_reset', () => {
    writeFileSync(file(), '{not json')
    expect(open().get().device).toBeNull()
    writeFileSync(file(), JSON.stringify({ version: 1, enabled: 'yes', extra: 1 }))
    expect(open().get().enabled).toBe(false)
    expect(reports).toEqual(['corrupt_reset', 'corrupt_reset'])
  })

  it('a write the disk refuses is undone and throws store_write_failed', () => {
    const s = createRemoteStore({ dir: join(dir, 'missing'), report: () => {}, log: () => {} })
    expect(() => s.setEnabled(true)).toThrow('store_write_failed')
    expect(s.get().enabled).toBe(false)
    expect(() => s.setDevice(device())).toThrow('store_write_failed')
    expect(s.get().device).toBeNull()
  })

  it('a refused lastSeenAt write is kept for the run and reported write_failed', () => {
    const s = open()
    s.setDevice(device())
    rmSync(dir, { recursive: true, force: true })
    s.touchLastSeen(5)
    expect(s.get().device?.lastSeenAt).toBe(5)
    expect(reports).toEqual(['write_failed'])
  })

  it('touchLastSeen with no device writes nothing', () => {
    const s = open()
    s.touchLastSeen(5)
    expect(() => statSync(file())).toThrow()
  })
})
