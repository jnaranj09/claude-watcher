// The upload store closes the `.part` file's handle on every path (B1 review): success, the cap,
// a stream error, and a throw after the copy. `open` is wrapped (pass-through) so each handle's
// `close` is counted; a handle left open is a leaked file descriptor until GC.
import { Readable } from 'node:stream'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUploadStore } from './uploadStore'
import type { OpenSpy } from './test/closeCountingFs'

const opened = vi.hoisted((): OpenSpy => ({ handles: [], beforeOpen: null }))
vi.mock('node:fs/promises', async (importOriginal) =>
  (await import('./test/closeCountingFs')).closeCountingFs(await importOriginal(), opened)
)

describe('upload store: the part handle', () => {
  let dir: string
  const make = (): ReturnType<typeof createUploadStore> =>
    createUploadStore({ dir, now: () => 1_700_000_000_000, report: () => {}, log: () => {} })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'uploads-handle-'))
    opened.handles.length = 0
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('is closed once after a good upload', async () => {
    const res = await make().save('sid1', 'a.txt', Readable.from([Buffer.from('hi')]), 2)
    expect(res.ok).toBe(true)
    expect(opened.handles).toEqual([{ closes: 1 }])
  })

  it('is closed once after a stream error', async () => {
    async function* gen(): AsyncGenerator<Buffer> {
      yield Buffer.from('abc')
      throw new Error('boom')
    }
    const res = await make().save('sid1', 'a.txt', Readable.from(gen()), null)
    expect(res).toEqual({ ok: false, code: 'internal' })
    expect(opened.handles).toEqual([{ closes: 1 }])
  })

  it('is closed when a throw follows the copy (the body refuses to be destroyed once)', async () => {
    const chunk = Buffer.alloc(1024 * 1024)
    async function* gen(): AsyncGenerator<Buffer> {
      for (let i = 0; i < 51; i++) yield chunk
    }
    // A bare async iterable: leaving the loop does not destroy it, so the store's own destroy
    // call after the copy is the first, and it throws.
    let destroys = 0
    const body = {
      [Symbol.asyncIterator]: () => gen(),
      destroy: () => {
        destroys += 1
        if (destroys === 1) throw new Error('destroy failed')
      }
    } as unknown as NodeJS.ReadableStream
    const res = await make().save('sid1', 'big.bin', body, null)
    expect(res).toEqual({ ok: false, code: 'internal' })
    expect(opened.handles).toEqual([{ closes: 1 }])
  })
})
