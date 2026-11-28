// The cache copy of a picked or shared file is removed once its upload ends, and nothing outside the
// app's cache is ever touched: a recent photo is the owner's original (`file:///storage/...`).
import { describe, expect, it, vi } from 'vitest'
import { releaseCopy } from './cacheCopy'
import { createFakeFilesNative } from './fakeFilesNative'

const CACHE = 'file:///data/user/0/app/cache/'

function deps() {
  const native = createFakeFilesNative()
  const deleted: string[] = []
  return {
    native,
    deleted,
    d: {
      cacheDir: CACHE,
      native,
      deleteFile: (uri: string) => {
        deleted.push(uri)
        return Promise.resolve()
      }
    }
  }
}

describe('releaseCopy', () => {
  it('a share copy goes through native deleteCacheFile', async () => {
    const { native, deleted, d } = deps()
    await releaseCopy(`${CACHE}shared/1-a.pdf`, d)
    expect(native.deleted).toEqual([`${CACHE}shared/1-a.pdf`])
    expect(deleted).toEqual([])
  })

  it('a picker copy in the cache is deleted from the cache', async () => {
    const { native, deleted, d } = deps()
    await releaseCopy(`${CACHE}DocumentPicker/x.txt`, d)
    await releaseCopy(`${CACHE}ImagePicker/y.jpg`, d)
    expect(deleted).toEqual([`${CACHE}DocumentPicker/x.txt`, `${CACHE}ImagePicker/y.jpg`])
    expect(native.deleted).toEqual([])
  })

  it.each([
    'file:///storage/emulated/0/DCIM/Camera/photo.jpg',
    'content://media/external/images/media/1',
    `${CACHE}../files/secret`,
    `${CACHE}%2E%2E/files/x`,
    `${CACHE}shared/%2e%2E/x`,
    `${CACHE}%E0%A4%A`,
    'file:///data/user/0/app/cache-other/x'
  ])('never deletes %s', async (uri) => {
    const { native, deleted, d } = deps()
    await releaseCopy(uri, d)
    expect(deleted).toEqual([])
    expect(native.deleted).toEqual([])
  })

  it('does nothing without a cache folder', async () => {
    const { native, deleted, d } = deps()
    await releaseCopy(`${CACHE}x`, { ...d, cacheDir: null })
    expect(deleted).toEqual([])
    expect(native.deleted).toEqual([])
  })

  it('a failed delete is logged by code only and never throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { d } = deps()
    await releaseCopy(`${CACHE}DocumentPicker/x.txt`, {
      ...d,
      deleteFile: () => Promise.reject(new Error(`boom ${CACHE}`))
    })
    await releaseCopy(`${CACHE}shared/x.txt`, {
      ...d,
      native: {
        ...d.native,
        deleteCacheFile: () => {
          throw new Error('boom')
        }
      }
    })
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      '[files] code=cache_delete_failed',
      '[files] code=cache_delete_failed'
    ])
  })

  it('a share copy with no native module is left (nothing else may delete it)', async () => {
    const { deleted, d } = deps()
    await releaseCopy(`${CACHE}shared/1-a.pdf`, { ...d, native: null })
    expect(deleted).toEqual([])
  })
})

describe('releaseCopy: edges', () => {
  it('a cache folder given without its slash never matches a sibling (cache-evil)', async () => {
    const { native, deleted, d } = deps()
    const bare = CACHE.slice(0, -1)
    await releaseCopy(`${bare}-evil/x`, { ...d, cacheDir: bare })
    await releaseCopy(`${bare}-evil/shared/x`, { ...d, cacheDir: bare })
    expect(deleted).toEqual([])
    expect(native.deleted).toEqual([])
    await releaseCopy(`${CACHE}DocumentPicker/x`, { ...d, cacheDir: bare })
    expect(deleted).toEqual([`${CACHE}DocumentPicker/x`])
  })

  it('a share copy whose name is encoded (a space) is still removed', async () => {
    const { native, d } = deps()
    await releaseCopy(`${CACHE}shared/1-a%20b.pdf`, d)
    expect(native.deleted).toEqual([`${CACHE}shared/1-a%20b.pdf`])
  })

  it('a share copy with no native module logs that nothing could release it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { d } = deps()
    await releaseCopy(`${CACHE}shared/1-a.pdf`, { ...d, native: null })
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual(['[files] code=cache_release_unset'])
  })
})
