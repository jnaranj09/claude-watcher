// The store interfaces the file transfer's tracks share (spec 2026-11-27-file-transfer): the upload
// store (phone to desktop) and the offer store (claude to phone). Types only.
import type { FileOffer } from '../../shared/remote/files'

export interface UploadStore {
  /** Streams `body` into the session's folder. Resolves the absolute path, or a code. */
  save(
    sessionId: string,
    rawName: string,
    body: NodeJS.ReadableStream,
    declaredLength: number | null
  ): Promise<
    | { ok: true; path: string }
    | { ok: false; code: 'too_large' | 'name_invalid' | 'disk_full' | 'internal' }
  >
  rebind(oldSessionId: string, newSessionId: string): void
  /** Deletes every folder the index lists for these ids. Never throws; logs a code. */
  removeSessions(sessionIds: readonly string[]): void
  /** `<userData>/uploads`, the sessions' extra folder (hook settings file, else `--add-dir`). */
  root(): string
}

export interface OfferStore {
  /** Checks the file (regular, readable, ≤ FILE_MAX_BYTES; symlinks resolved then re-checked).
   *  ONE realpath: it is fenced (nothing in userData but uploads/) and it is what gets recorded. */
  offer(
    sessionId: string,
    terminalId: string,
    absolutePath: string
  ):
    | { ok: true; offer: FileOffer }
    | {
        ok: false
        code: 'not_found' | 'not_a_file' | 'too_large' | 'offer_limit' | 'not_allowed'
      }
  /** The open offer's path, re-checked now; or a download code. */
  open(
    offerId: string
  ):
    | { ok: true; path: string; name: string; size: number }
    | { ok: false; code: 'offer_not_found' | 'file_gone' | 'too_large' }
  list(): FileOffer[]
  rebind(oldSessionId: string, newSessionId: string): void
  drop(sessionId: string): void
  onChange(listener: () => void): () => void
}
