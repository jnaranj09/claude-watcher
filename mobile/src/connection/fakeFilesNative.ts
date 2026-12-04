// A fake `FilesNative` for the files tests: hands out the shared files once (native clears the
// intent) and records deletes, saves and opens.
import type { FilesNative, SharedFile } from './filesNative'

export interface FakeFilesNative extends FilesNative {
  shared: SharedFile[]
  deleted: string[]
  saved: { cacheUri: string; name: string; mime: string }[]
  opened: { contentUri: string; mime: string }[]
  /** Set to make the next saves reject. */
  saveError: Error | null
  openResult: boolean
  /** URIs `exists` answers false for: files deleted from Downloads. */
  removed: string[]
}

export function createFakeFilesNative(): FakeFilesNative {
  const fake: FakeFilesNative = {
    shared: [],
    deleted: [],
    saved: [],
    opened: [],
    saveError: null,
    openResult: true,
    removed: [],
    takeSharedFiles() {
      const files = fake.shared
      fake.shared = []
      return Promise.resolve(files)
    },
    deleteCacheFile(uri) {
      fake.deleted.push(uri)
    },
    saveToDownloads(cacheUri, name, mime) {
      if (fake.saveError !== null) return Promise.reject(fake.saveError)
      fake.saved.push({ cacheUri, name, mime })
      return Promise.resolve(`content://media/external/downloads/${fake.saved.length}`)
    },
    openWith(contentUri, mime) {
      fake.opened.push({ contentUri, mime })
      return fake.openResult
    },
    exists(contentUri) {
      return !fake.removed.includes(contentUri)
    }
  }
  return fake
}
