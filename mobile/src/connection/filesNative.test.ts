// The share intent's copies cross from Kotlin into JS here: one fail-closed boundary, and the
// Kotlin size cap equals the shared one.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FILE_MAX_BYTES } from '@shared/remote/files'
import { parseSharedFiles } from './filesNative'
import { createFakeFilesNative } from './fakeFilesNative'

const SHARED_FILES_KT = fileURLToPath(
  new URL(
    '../../modules/remote-service/android/src/main/java/expo/modules/remoteservice/SharedFiles.kt',
    import.meta.url
  )
)

const photo = {
  uri: 'file:///data/cache/shared/a1-photo.jpg',
  name: 'photo.jpg',
  size: 12,
  mime: 'image/jpeg'
}

describe('parseSharedFiles', () => {
  it('passes a well-formed list, a null mime included', () => {
    const logs: string[] = []
    const files = [photo, { ...photo, name: 'notes', mime: null }]
    expect(parseSharedFiles(files, (m) => logs.push(m))).toEqual(files)
    expect(logs).toEqual([])
  })

  it('passes an oversize copy with its real size (the screen shows the too-large line)', () => {
    const big = { ...photo, size: FILE_MAX_BYTES + 1 }
    expect(parseSharedFiles([big], () => {})).toEqual([big])
  })

  it('fails closed on a bad list and logs only a path and a code, never the value', () => {
    const logs: string[] = []
    const bad = [photo, { ...photo, uri: 'content://media/secret-name.jpg' }]
    expect(parseSharedFiles(bad, (m) => logs.push(m))).toEqual([])
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatch(/code=bad_shared_files path=1\.uri$/)
    expect(logs[0]).not.toContain('secret-name')
  })

  it.each([
    ['not a list', { files: [] }],
    ['a negative size', [{ ...photo, size: -1 }]],
    ['an empty name', [{ ...photo, name: '' }]],
    ['an extra key', [{ ...photo, path: '/x' }]]
  ])('fails closed on %s', (_, raw) => {
    expect(parseSharedFiles(raw, () => {})).toEqual([])
  })
})

describe('Kotlin size cap', () => {
  it('equals FILE_MAX_BYTES (the copy stops past exactly this)', () => {
    const m = /const val FILE_MAX_BYTES\s*=\s*(\d+)L\s*\*\s*(\d+)\s*\*\s*(\d+)/.exec(
      readFileSync(SHARED_FILES_KT, 'utf8')
    )
    expect(m).not.toBeNull()
    const [, a, b, c] = m ?? []
    expect(Number(a) * Number(b) * Number(c)).toBe(FILE_MAX_BYTES)
  })
})

describe('createFakeFilesNative', () => {
  it('hands the shared files out once, as the intent is cleared after taking', async () => {
    const fake = createFakeFilesNative()
    fake.shared = [photo]
    await expect(fake.takeSharedFiles()).resolves.toEqual([photo])
    await expect(fake.takeSharedFiles()).resolves.toEqual([])
  })

  it('records deletes, saves and opens', async () => {
    const fake = createFakeFilesNative()
    fake.deleteCacheFile(photo.uri)
    await expect(fake.saveToDownloads(photo.uri, 'photo.jpg', 'image/jpeg')).resolves.toBe(
      'content://media/external/downloads/1'
    )
    fake.openResult = false
    expect(fake.openWith('content://media/external/downloads/1', 'image/jpeg')).toBe(false)
    expect(fake.deleted).toEqual([photo.uri])
    expect(fake.saved).toEqual([{ cacheUri: photo.uri, name: 'photo.jpg', mime: 'image/jpeg' }])
    expect(fake.opened).toEqual([
      { contentUri: 'content://media/external/downloads/1', mime: 'image/jpeg' }
    ])
  })

  it('a refused save rejects', async () => {
    const fake = createFakeFilesNative()
    fake.saveError = new Error('save_failed')
    await expect(fake.saveToDownloads(photo.uri, 'photo.jpg', 'image/jpeg')).rejects.toThrow(
      'save_failed'
    )
  })
})
