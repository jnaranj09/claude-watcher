// The file side of the native module (`modules/remote-service`), as the files code sees it: the
// share intent's copies, the cache clean-up, the save to Downloads and Android's open chooser. The
// callers take it as an argument, so tests pass `createFakeFilesNative()`. The shared files are
// checked here, at their one boundary (fail-closed; only a PATH and a CODE are logged, never a name
// or a path). `./zodConfig` MUST stay the first import.
import './zodConfig'
import { z } from 'zod'

/** One file another app shared into this one, already copied by native into `cacheDir/shared/`. */
export const SharedFileSchema = z
  .object({
    /** `file://` of the cache copy (the legacy upload reads only `file://`). */
    uri: z.string().startsWith('file://'),
    name: z.string().min(1),
    /** The real size. Over `FILE_MAX_BYTES` native stopped copying and no copy is left. */
    size: z.number().int().min(0),
    mime: z.string().min(1).nullable()
  })
  .strict()
export type SharedFile = z.infer<typeof SharedFileSchema>

const SharedFilesSchema = z.array(SharedFileSchema)

export interface FilesNative {
  /**
   * The pending share intent's files (empty when none); the intent is cleared after taking. Async:
   * native copies up to `FILE_MAX_BYTES` per file off the JS thread.
   */
  takeSharedFiles(): Promise<SharedFile[]>
  /** Removes one copy under `cacheDir/shared/`: after its upload ends (success or not), or when
   *  the share is dropped without an upload. */
  deleteCacheFile(uri: string): void
  /** Copies a cache file into Downloads (MediaStore); resolves to its `content://` URI. */
  saveToDownloads(cacheUri: string, name: string, mime: string): Promise<string>
  /**
   * Android's chooser for `ACTION_VIEW` with a read grant. False only for a URI that is not
   * `content://`, or when the chooser activity could not start; with no app for the type, the
   * chooser itself says "No apps can perform this action".
   */
  openWith(contentUri: string, mime: string): boolean
  /**
   * Whether a file this app saved to Downloads is still there (the operator can delete it from a
   * file manager). True when native cannot tell, so Open still tries.
   */
  exists(contentUri: string): boolean
}

/** The native list, or `[]` when it does not parse. */
export function parseSharedFiles(raw: unknown, log: (m: string) => void): SharedFile[] {
  const parsed = SharedFilesSchema.safeParse(raw)
  if (parsed.success) return parsed.data
  log(`[files] code=bad_shared_files path=${parsed.error.issues[0]?.path.join('.') ?? ''}`)
  return []
}
