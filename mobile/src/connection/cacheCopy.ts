// A picked or shared file's cache copy, removed once its upload ends (success or not). Only a URI
// inside the app's own cache is ever removed: the document and image pickers copy into it, and
// native copies a share into `cache/shared/`. Anything else (a recent photo's
// `file:///storage/...` original, a `content://` URI) is the owner's file and is left alone. The
// share copies go through native `deleteCacheFile` (it removes only inside `cache/shared/`); the
// picker copies through the file system. Never throws; a failed delete logs a code only (never the
// path or the name).
import type { FilesNative } from './filesNative'

export interface CacheCopyDeps {
  /** `FileSystem.cacheDirectory`: `file://…/cache/`, null when unknown. */
  cacheDir: string | null
  native: FilesNative | null
  /** Deletes one picker copy (`FileSystem.deleteAsync`, idempotent). */
  deleteFile: (uri: string) => Promise<void>
}

const SHARED_DIR = 'shared/'

function logFailed(): void {
  console.warn('[files] code=cache_delete_failed')
}

/** The URI part decoded; null when it does not decode (never followed). */
function decoded(part: string): string | null {
  try {
    return decodeURIComponent(part)
  } catch {
    return null
  }
}

export async function releaseCopy(uri: string, deps: CacheCopyDeps): Promise<void> {
  if (deps.cacheDir === null || deps.cacheDir === '') return
  // The folder itself, never a sibling that shares its name's start (`cache-other/`).
  const cacheDir = deps.cacheDir.endsWith('/') ? deps.cacheDir : `${deps.cacheDir}/`
  if (!uri.startsWith(cacheDir)) return
  const rest = decoded(uri.slice(cacheDir.length))
  // A `..` segment could climb out of the cache, also when encoded (`%2E%2E`): the segments are
  // checked decoded. Not refused for a bare `%`: a share copy's URI encodes its name (a space is
  // `%20`, `Uri.fromFile`).
  if (rest === null || rest === '') return
  if (rest.split('/').some((part) => part === '..' || part === '.')) return
  if (rest.startsWith(SHARED_DIR)) {
    if (deps.native === null) {
      console.warn('[files] code=cache_release_unset')
      return
    }
    try {
      deps.native.deleteCacheFile(uri)
    } catch {
      logFailed()
    }
    return
  }
  await deps.deleteFile(uri).catch(logFailed)
}
