// The files client's two edges left after D2: an abort that lands while the pairing is read (or
// before the save) starts no transfer, and an error answer with no known body code still maps by
// its HTTP status (413, 410, 404), as the route documents them.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileOffer } from '@shared/remote/files'
import { createFakeFilesNative } from './fakeFilesNative'

const fs = vi.hoisted(() => ({
  uploads: 0,
  downloads: 0,
  deleted: [] as string[],
  uploadImpl: null as null | (() => Promise<unknown>),
  downloadImpl: null as null | (() => Promise<unknown>),
  /** Runs while `loadPairing` is awaited (the test aborts here). */
  duringPairing: (): void => undefined
}))

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
  createUploadTask: () => {
    fs.uploads += 1
    return {
      uploadAsync: () => (fs.uploadImpl as () => Promise<unknown>)(),
      cancelAsync: () => Promise.resolve()
    }
  },
  createDownloadResumable: () => {
    fs.downloads += 1
    return {
      downloadAsync: () => (fs.downloadImpl as () => Promise<unknown>)(),
      cancelAsync: () => Promise.resolve()
    }
  },
  readAsStringAsync: () => Promise.resolve(''),
  deleteAsync: (uri: string) => {
    fs.deleted.push(uri)
    return Promise.resolve()
  }
}))
vi.mock('./tokenStore', () => ({
  loadPairing: async () => {
    await Promise.resolve()
    fs.duringPairing()
    return { url: 'ws://100.64.0.1:9283/v1/remote', token: 'tok' }
  }
}))

import { downloadOffer, uploadFile } from './files'

const file = { uri: 'file:///cache/shared/a.txt', name: 'a.txt', size: 10 }
const offer: FileOffer = {
  id: 'b'.repeat(32),
  terminalId: 't1',
  name: 'r.pdf',
  size: 5,
  offeredAt: 1,
  state: 'open'
}
const noop = (): void => undefined
const live = (): AbortSignal => new AbortController().signal

beforeEach(() => {
  fs.uploads = 0
  fs.downloads = 0
  fs.deleted = []
  fs.duringPairing = () => undefined
  fs.uploadImpl = () => Promise.resolve({ status: 200, body: '{"path":"/u/a.txt"}' })
  fs.downloadImpl = () => Promise.resolve({ status: 200, uri: 'x', headers: {} })
})

describe('an abort while the pairing is read', () => {
  it('starts no upload', async () => {
    const c = new AbortController()
    fs.duringPairing = () => c.abort()
    expect(await uploadFile(file, 't1', noop, c.signal)).toEqual({ ok: false, code: 'no_answer' })
    expect(fs.uploads).toBe(0)
  })

  it('starts no download and saves nothing', async () => {
    const c = new AbortController()
    fs.duringPairing = () => c.abort()
    const native = createFakeFilesNative()
    expect(await downloadOffer(offer, noop, c.signal, native)).toEqual({
      ok: false,
      code: 'no_answer'
    })
    expect(fs.downloads).toBe(0)
    expect(native.saved).toEqual([])
  })
})

describe('an abort as the download ends', () => {
  it('skips the save and still removes the cache copy', async () => {
    const c = new AbortController()
    fs.downloadImpl = () => {
      c.abort()
      return Promise.resolve({ status: 200, uri: 'x', headers: {} })
    }
    const native = createFakeFilesNative()
    expect(await downloadOffer(offer, noop, c.signal, native)).toEqual({
      ok: false,
      code: 'no_answer'
    })
    expect(native.saved).toEqual([])
    expect(fs.deleted).toEqual([`file:///cache/ft-${offer.id}`])
  })
})

describe('an error answer with no known body code maps by its status', () => {
  it.each([
    [413, 'too_large'],
    [404, 'terminal_not_found']
  ])('upload %i is %s', async (status, code) => {
    fs.uploadImpl = () => Promise.resolve({ status, body: '' })
    expect(await uploadFile(file, 't1', noop, live())).toEqual({ ok: false, code })
  })

  it.each([
    [413, 'too_large'],
    [410, 'file_gone'],
    [404, 'offer_not_found']
  ])('download %i is %s', async (status, code) => {
    fs.downloadImpl = () => Promise.resolve({ status, uri: 'x' })
    const native = createFakeFilesNative()
    expect(await downloadOffer(offer, noop, live(), native)).toEqual({ ok: false, code })
    expect(native.saved).toEqual([])
  })

  it('a known body code still wins over the status', async () => {
    fs.uploadImpl = () => Promise.resolve({ status: 404, body: '{"code":"disk_full"}' })
    expect(await uploadFile(file, 't1', noop, live())).toEqual({ ok: false, code: 'disk_full' })
  })
})
