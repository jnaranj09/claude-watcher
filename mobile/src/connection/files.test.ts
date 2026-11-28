// The phone's upload and download over HTTP: the contract's size cap, its refusal codes, and the
// token that must never leave the Authorization header. `expo-file-system/legacy` is mocked
// exactly: SDK 58's root import throws at run time, so a root import fails here.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FILE_MAX_BYTES, FILE_NAME_HEADER, REMOTE_FILES_PATH } from '@shared/remote/files'
import type { FileOffer } from '@shared/remote/files'
import { createFakeFilesNative } from './fakeFilesNative'

const TOKEN = 'secret-device-token'

interface UploadCall {
  url: string
  fileUri: string
  options: { headers?: Record<string, string>; uploadType?: number }
  callback: ((d: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void) | undefined
}
const fs = vi.hoisted(() => ({
  uploads: [] as unknown[],
  downloads: [] as unknown[],
  deleted: [] as string[],
  uploadImpl: null as null | (() => Promise<unknown>),
  downloadImpl: null as null | (() => Promise<unknown>),
  bodies: {} as Record<string, string>,
  cancels: 0
}))

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
  createUploadTask: (url: string, fileUri: string, options: unknown, callback: unknown) => {
    fs.uploads.push({ url, fileUri, options, callback })
    return {
      uploadAsync: () => (fs.uploadImpl as () => Promise<unknown>)(),
      cancelAsync: () => {
        fs.cancels += 1
        return Promise.resolve()
      }
    }
  },
  createDownloadResumable: (url: string, fileUri: string, options: unknown, callback: unknown) => {
    fs.downloads.push({ url, fileUri, options, callback })
    return {
      downloadAsync: () => (fs.downloadImpl as () => Promise<unknown>)(),
      cancelAsync: () => {
        fs.cancels += 1
        return Promise.resolve()
      }
    }
  },
  readAsStringAsync: (uri: string) => Promise.resolve(fs.bodies[uri] ?? ''),
  deleteAsync: (uri: string) => {
    fs.deleted.push(uri)
    return Promise.resolve()
  }
}))
vi.mock('./tokenStore', () => ({
  loadPairing: () => Promise.resolve({ url: 'ws://100.64.0.1:9283/v1/remote', token: TOKEN })
}))

import { downloadOffer, uploadFile } from './files'

const file = { uri: 'file:///cache/shared/a-x.txt', name: 'a b.txt', size: 10 }
const offer: FileOffer = {
  id: 'a'.repeat(32),
  terminalId: 't1',
  name: 'report.pdf',
  size: 5,
  offeredAt: 1,
  state: 'open'
}
const noop = () => undefined
const live = () => new AbortController().signal

beforeEach(() => {
  fs.uploads = []
  fs.downloads = []
  fs.deleted = []
  fs.bodies = {}
  fs.cancels = 0
  fs.uploadImpl = () => Promise.resolve({ status: 200, body: '{"path":"/home/u/up/a.txt"}' })
  fs.downloadImpl = () =>
    Promise.resolve({
      status: 200,
      uri: 'file:///cache/x',
      headers: { 'Content-Type': 'application/pdf' }
    })
})

describe('uploadFile', () => {
  it('posts the raw file to the terminal with the bearer and the encoded name, then returns the path', async () => {
    const progress: [number, number][] = []
    const p = uploadFile(file, 't 1', (s, t) => progress.push([s, t]), live())
    const r = await p
    expect(r).toEqual({ ok: true, path: '/home/u/up/a.txt' })
    const call = fs.uploads[0] as UploadCall
    expect(call.url).toBe(`http://100.64.0.1:9283${REMOTE_FILES_PATH}?terminal=t%201`)
    expect(call.fileUri).toBe(file.uri)
    expect(call.options.uploadType).toBe(0)
    expect(call.options.headers).toEqual({
      authorization: `Bearer ${TOKEN}`,
      [FILE_NAME_HEADER]: 'a%20b.txt'
    })
    call.callback?.({ totalBytesSent: 4, totalBytesExpectedToSend: 10 })
    expect(progress).toEqual([[4, 10]])
    expect(call.url).not.toContain(TOKEN)
  })

  it('refuses an oversize file before any request', async () => {
    const r = await uploadFile({ ...file, size: FILE_MAX_BYTES + 1 }, 't1', noop, live())
    expect(r).toEqual({ ok: false, code: 'too_large' })
    expect(fs.uploads).toEqual([])
  })

  it('reads only file:// URIs', async () => {
    const r = await uploadFile({ ...file, uri: 'content://x/1' }, 't1', noop, live())
    expect(r).toEqual({ ok: false, code: 'no_answer' })
    expect(fs.uploads).toEqual([])
  })

  it('never starts when already aborted', async () => {
    const c = new AbortController()
    c.abort()
    expect(await uploadFile(file, 't1', noop, c.signal)).toEqual({ ok: false, code: 'no_answer' })
    expect(fs.uploads).toEqual([])
  })

  it.each([
    [413, 'too_large'],
    [404, 'terminal_not_found'],
    [507, 'disk_full'],
    [400, 'name_invalid']
  ])('maps a %i body code to %s', async (status, code) => {
    fs.uploadImpl = () => Promise.resolve({ status, body: JSON.stringify({ code }) })
    expect(await uploadFile(file, 't1', noop, live())).toEqual({ ok: false, code })
  })

  it('maps an unknown or unparsable error body to internal', async () => {
    fs.uploadImpl = () => Promise.resolve({ status: 500, body: '{"code":"weird"}' })
    expect(await uploadFile(file, 't1', noop, live())).toEqual({ ok: false, code: 'internal' })
    fs.uploadImpl = () => Promise.resolve({ status: 401, body: 'nope' })
    expect(await uploadFile(file, 't1', noop, live())).toEqual({ ok: false, code: 'internal' })
  })

  it('treats a 200 that does not parse as a failure', async () => {
    fs.uploadImpl = () => Promise.resolve({ status: 200, body: '{"path":""}' })
    expect(await uploadFile(file, 't1', noop, live())).toEqual({ ok: false, code: 'internal' })
    fs.uploadImpl = () => Promise.resolve({ status: 200, body: 'not json' })
    expect(await uploadFile(file, 't1', noop, live())).toEqual({ ok: false, code: 'internal' })
  })

  it('maps a network error to no_answer and never echoes the token', async () => {
    fs.uploadImpl = () => Promise.reject(new Error(`boom ${TOKEN}`))
    const r = await uploadFile(file, 't1', noop, live())
    expect(r).toEqual({ ok: false, code: 'no_answer' })
    expect(JSON.stringify(r)).not.toContain(TOKEN)
  })

  it('cancels the task on abort', async () => {
    const c = new AbortController()
    let release: (v: unknown) => void = noop
    fs.uploadImpl = () => new Promise((res) => (release = res))
    const p = uploadFile(file, 't1', noop, c.signal)
    await vi.waitFor(() => expect(fs.uploads.length).toBe(1))
    c.abort()
    await vi.waitFor(() => expect(fs.cancels).toBe(1))
    release(undefined)
    expect(await p).toEqual({ ok: false, code: 'no_answer' })
  })
})

describe('downloadOffer', () => {
  it('downloads into the cache, saves to Downloads, deletes the cache copy', async () => {
    const native = createFakeFilesNative()
    const r = await downloadOffer(offer, noop, live(), native)
    expect(r).toEqual({
      ok: true,
      contentUri: 'content://media/external/downloads/1',
      mime: 'application/pdf'
    })
    const call = fs.downloads[0] as { url: string; fileUri: string; options: { headers: object } }
    expect(call.url).toBe(`http://100.64.0.1:9283${REMOTE_FILES_PATH}/${offer.id}`)
    expect(call.options.headers).toEqual({ authorization: `Bearer ${TOKEN}` })
    expect(call.url).not.toContain(TOKEN)
    expect(native.saved).toEqual([
      { cacheUri: call.fileUri, name: 'report.pdf', mime: 'application/pdf' }
    ])
    expect(fs.deleted).toEqual([call.fileUri])
  })

  it.each([
    [{ 'Content-Type': 'application/octet-stream' }, 'report.pdf', 'application/pdf'],
    [undefined, 'report.pdf', 'application/pdf'],
    [{ 'Content-Type': 'application/octet-stream' }, 'data.zzz', 'application/octet-stream']
  ])('the desktop’s %o for %s is saved and opened as %s', async (headers, name, mime) => {
    const native = createFakeFilesNative()
    fs.downloadImpl = () => Promise.resolve({ status: 200, uri: 'file:///cache/x', headers })
    const r = await downloadOffer({ ...offer, name }, noop, live(), native)
    expect(r).toEqual({ ok: true, contentUri: 'content://media/external/downloads/1', mime })
    expect(native.saved.map((s) => s.mime)).toEqual([mime])
  })

  it.each([
    [410, 'file_gone'],
    [404, 'offer_not_found'],
    [413, 'too_large']
  ])('maps a %i body code to %s and saves nothing', async (status, code) => {
    const native = createFakeFilesNative()
    fs.downloadImpl = () => Promise.resolve({ status, uri: `file:///cache/ft-${offer.id}` })
    fs.bodies[`file:///cache/ft-${offer.id}`] = JSON.stringify({ code })
    expect(await downloadOffer(offer, noop, live(), native)).toEqual({ ok: false, code })
    expect(native.saved).toEqual([])
    expect(fs.deleted).toEqual([`file:///cache/ft-${offer.id}`])
  })

  it('maps an unknown error body to no_answer', async () => {
    const native = createFakeFilesNative()
    fs.downloadImpl = () => Promise.resolve({ status: 500, uri: `file:///cache/ft-${offer.id}` })
    fs.bodies[`file:///cache/ft-${offer.id}`] = '{"code":"weird"}'
    expect(await downloadOffer(offer, noop, live(), native)).toEqual({
      ok: false,
      code: 'no_answer'
    })
  })

  it('maps a network error to no_answer and still cleans the cache', async () => {
    const native = createFakeFilesNative()
    fs.downloadImpl = () => Promise.reject(new Error(`boom ${TOKEN}`))
    const r = await downloadOffer(offer, noop, live(), native)
    expect(r).toEqual({ ok: false, code: 'no_answer' })
    expect(fs.deleted.length).toBe(1)
  })

  it('turns a failed save into a failure, not a success', async () => {
    const native = createFakeFilesNative()
    native.saveError = new Error('ERR_DOWNLOADS_UNSUPPORTED')
    const r = await downloadOffer(offer, noop, live(), native)
    expect(r).toEqual({ ok: false, code: 'no_answer' })
    expect(fs.deleted.length).toBe(1)
  })

  it('reports progress and cancels on abort', async () => {
    const native = createFakeFilesNative()
    const c = new AbortController()
    const progress: [number, number][] = []
    let release: (v: unknown) => void = noop
    fs.downloadImpl = () => new Promise((res) => (release = res))
    const p = downloadOffer(offer, (s, t) => progress.push([s, t]), c.signal, native)
    await vi.waitFor(() => expect(fs.downloads.length).toBe(1))
    const cb = (fs.downloads[0] as { callback: (d: object) => void }).callback
    cb({ totalBytesWritten: 2, totalBytesExpectedToWrite: 5 })
    expect(progress).toEqual([[2, 5]])
    c.abort()
    await vi.waitFor(() => expect(fs.cancels).toBe(1))
    release(undefined)
    expect(await p).toEqual({ ok: false, code: 'no_answer' })
    expect(native.saved).toEqual([])
  })
})
