// The download closes the offered file's handle when the phone goes away while the route is still
// opening the file (B3 review): by then the response has already closed, so nothing that waits for
// its `close` would fire. `open` is held at a gate (close-counting fs) until the client is gone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, request, type Server } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OpenSpy } from '../files/test/closeCountingFs'
import { handleDownload, type RemoteFilesDeps } from './remoteFiles'

const spy = vi.hoisted((): OpenSpy => ({ handles: [], beforeOpen: null }))
vi.mock('node:fs/promises', async (importOriginal) =>
  (await import('../files/test/closeCountingFs')).closeCountingFs(await importOriginal(), spy)
)

const ID = 'b'.repeat(32)
let dir: string
let own: Server | null

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remote-files-handle-'))
  spy.handles.length = 0
  spy.beforeOpen = null
  own = null
})
afterEach(() => {
  own?.close()
  own?.closeAllConnections()
  rmSync(dir, { recursive: true, force: true })
})

describe('remote files: the download handle', () => {
  it('is closed when the client aborts while the file is being opened', async () => {
    const size = 4 * 1024 * 1024
    const path = join(dir, 'offered.bin')
    writeFileSync(path, Buffer.alloc(size))
    const deps: RemoteFilesDeps = {
      uploads: { save: () => Promise.resolve({ ok: false, code: 'internal' }) },
      offers: { open: () => ({ ok: true, path, name: 'offered.bin', size }) },
      sessionIdForTerminal: () => null
    }
    let opening = false
    let release: () => void = () => {}
    spy.beforeOpen = () => {
      opening = true
      return new Promise<void>((resolve) => (release = resolve))
    }
    let resClosed = false
    let handled = false
    own = createServer((req, res) => {
      res.on('close', () => (resClosed = true))
      void handleDownload(req, res, ID, deps).then(() => (handled = true))
    })
    await new Promise<void>((resolve) => own?.listen(0, '127.0.0.1', resolve))
    const port = (own.address() as { port: number }).port
    const client = request({
      host: '127.0.0.1',
      port,
      method: 'GET',
      path: `/v1/remote/files/${ID}`
    })
    client.on('error', () => {})
    client.end()
    await vi.waitFor(() => expect(opening).toBe(true))
    client.destroy()
    await vi.waitFor(() => expect(resClosed).toBe(true))
    release()
    await vi.waitFor(() => expect(handled).toBe(true))
    await vi.waitFor(() => expect(spy.handles).toEqual([{ closes: 1 }]), { timeout: 2000 })
  })
})
