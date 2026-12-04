// The JS bindings of the file functions: each forwards to the native module, and the shared files
// cross the fail-closed boundary in `filesNative.ts`.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = {
  takeSharedFiles: vi.fn(),
  deleteCacheFile: vi.fn(),
  saveToDownloads: vi.fn(),
  openWith: vi.fn()
}

vi.mock('expo', () => ({ requireNativeModule: () => native }))

const { createFilesNative } = await import('./index')

const photo = {
  uri: 'file:///data/cache/shared/a1-photo.jpg',
  name: 'photo.jpg',
  size: 12,
  mime: 'image/jpeg'
}

describe('createFilesNative', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('takeSharedFiles resolves to the parsed list', async () => {
    native.takeSharedFiles.mockResolvedValue([photo])
    await expect(createFilesNative().takeSharedFiles()).resolves.toEqual([photo])
  })

  it('takeSharedFiles fails closed to an empty list', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    native.takeSharedFiles.mockResolvedValue([
      { uri: 'content://x', name: 'x', size: 1, mime: null }
    ])
    await expect(createFilesNative().takeSharedFiles()).resolves.toEqual([])
  })

  it('forwards deleteCacheFile, saveToDownloads and openWith', async () => {
    native.saveToDownloads.mockResolvedValue('content://media/external/downloads/7')
    native.openWith.mockReturnValue(true)
    const files = createFilesNative()
    files.deleteCacheFile(photo.uri)
    await expect(files.saveToDownloads(photo.uri, 'photo.jpg', 'image/jpeg')).resolves.toBe(
      'content://media/external/downloads/7'
    )
    expect(files.openWith('content://media/external/downloads/7', 'image/jpeg')).toBe(true)
    expect(native.deleteCacheFile).toHaveBeenCalledWith(photo.uri)
    expect(native.saveToDownloads).toHaveBeenCalledWith(photo.uri, 'photo.jpg', 'image/jpeg')
    expect(native.openWith).toHaveBeenCalledWith(
      'content://media/external/downloads/7',
      'image/jpeg'
    )
  })
})
