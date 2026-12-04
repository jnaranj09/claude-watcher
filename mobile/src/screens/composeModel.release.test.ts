// A picked or shared file's cache copy is released once its upload ends, whether it succeeded,
// failed, threw or was cancelled: `startUploads` hands each URI to the copy releaser `App.tsx` sets.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UploadResult } from '../connection/files'
import {
  composeFor,
  releasePicked,
  setCopyReleaser,
  startUploads,
  useComposeStore
} from './composeModel'

let released: string[]

beforeEach(() => {
  useComposeStore.setState({ boxes: {} })
  released = []
  setCopyReleaser((uri) => released.push(uri))
})

afterEach(() => setCopyReleaser(null))

const file = (uri: string) => ({ uri, name: uri, size: 1 })

describe('startUploads releases each copy after its upload ends', () => {
  it('after a success and after a failure', async () => {
    await startUploads('t1', [file('file:///c/ok'), file('file:///c/bad')], (f) =>
      Promise.resolve<UploadResult>(
        f.uri.endsWith('ok') ? { ok: true, path: '/u/ok' } : { ok: false, code: 'internal' }
      )
    )
    expect(released.sort()).toEqual(['file:///c/bad', 'file:///c/ok'])
  })

  it('after an upload that throws', async () => {
    await startUploads('t1', [file('file:///c/x')], () => Promise.reject(new Error('boom')))
    expect(released).toEqual(['file:///c/x'])
  })

  it('not before the upload ends', async () => {
    let finish: (r: UploadResult) => void = () => undefined
    const running = startUploads(
      't1',
      [file('file:///c/x')],
      () => new Promise<UploadResult>((r) => (finish = r))
    )
    await Promise.resolve()
    expect(released).toEqual([])
    finish({ ok: true, path: '/u/x' })
    await running
    expect(released).toEqual(['file:///c/x'])
  })

  it('after a cancel (the box cleared while it ran)', async () => {
    let finish: (r: UploadResult) => void = () => undefined
    const running = startUploads(
      't1',
      [file('file:///c/x')],
      () => new Promise<UploadResult>((r) => (finish = r))
    )
    composeFor('t1').clear()
    finish({ ok: false, code: 'no_answer' })
    await running
    expect(released).toEqual(['file:///c/x'])
  })

  it('a releaser that throws does not break the box', async () => {
    setCopyReleaser(() => {
      throw new Error('boom')
    })
    await startUploads('t1', [file('file:///c/x')], () =>
      Promise.resolve<UploadResult>({ ok: true, path: '/u/x' })
    )
    expect(composeFor('t1').items[0]?.state).toBe('done')
  })
})

describe('releasePicked', () => {
  it('with no releaser set logs a code (never the URI) and does not throw', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    setCopyReleaser(null)
    releasePicked('file:///c/secret-name.pdf')
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual(['[files] code=cache_release_unset'])
  })
})
