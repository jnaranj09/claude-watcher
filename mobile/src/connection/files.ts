// The phone's file transfer over HTTP (spec 2026-11-27-file-transfer): `uploadFile` sends a file to
// a terminal's desktop, `downloadOffer` fetches a file claude offered, `releasePickedCopy` removes
// an uploaded file's cache copy. The address and the token come from `loadPairing`; the token
// travels only in the Authorization header, never in a URL, a result or a log.
// `expo-file-system/legacy` on purpose: SDK 58's root import throws at run time.
import * as FileSystem from 'expo-file-system/legacy'
import {
  DOWNLOAD_ERROR_CODES,
  FILE_MAX_BYTES,
  FILE_NAME_HEADER,
  REMOTE_FILES_PATH,
  UPLOAD_ERROR_CODES,
  UploadAnswerSchema,
  type DownloadErrorCode,
  type FileOffer,
  type UploadErrorCode
} from '@shared/remote/files'
import { releaseCopy } from './cacheCopy'
import type { FilesNative } from './filesNative'
import { mimeForDownload } from './mimeType'
import { loadPairing } from './tokenStore'

export type UploadResult =
  | { ok: true; path: string }
  | { ok: false; code: UploadErrorCode | 'no_answer' | 'too_large' }
export type DownloadResult =
  /** `mime` is the type the file was saved to Downloads as (Open hands it to the chooser). */
  | { ok: true; contentUri: string; mime?: string }
  | { ok: false; code: DownloadErrorCode | 'no_answer' }
type Progress = (done: number, total: number) => void

/** `ws://host:port/v1/remote` becomes `http://host:port`; null when it is not a URL. */
function httpBase(wsUrl: string): string | null {
  try {
    const u = new URL(wsUrl)
    return `http://${u.host}`
  } catch {
    return null
  }
}

/** The `{code}` of an error body when it is one of `known`, else null. */
function bodyCode<T extends string>(body: string, known: readonly T[]): T | null {
  try {
    const code = (JSON.parse(body) as { code?: unknown } | null)?.code
    return known.find((k) => k === code) ?? null
  } catch {
    return null
  }
}

/** The code an error answer's HTTP status stands for, when its body carries no known code. */
const UPLOAD_STATUS: Partial<Record<number, UploadErrorCode>> = {
  413: 'too_large',
  404: 'terminal_not_found'
}
const DOWNLOAD_STATUS: Partial<Record<number, DownloadErrorCode>> = {
  413: 'too_large',
  410: 'file_gone',
  404: 'offer_not_found'
}

/** Runs `task`; an abort cancels it. Null when it threw, was cancelled or gave no result. */
async function runCancellable<T>(
  task: { cancelAsync(): Promise<void> },
  run: () => Promise<T | undefined | null>,
  signal: AbortSignal
): Promise<T | null> {
  const cancel = () => void task.cancelAsync().catch(() => undefined)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const result = await run()
    return signal.aborted ? null : (result ?? null)
  } catch {
    return null
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export async function uploadFile(
  f: { uri: string; name: string; size: number | null },
  terminalId: string,
  onProgress: Progress,
  signal: AbortSignal
): Promise<UploadResult> {
  if (f.size !== null && f.size > FILE_MAX_BYTES) return { ok: false, code: 'too_large' }
  if (!f.uri.startsWith('file://') || signal.aborted) return { ok: false, code: 'no_answer' }
  const pairing = await loadPairing().catch(() => null)
  const base = pairing === null ? null : httpBase(pairing.url)
  // Re-checked: an abort while the pairing was read must start no upload.
  if (pairing === null || base === null || signal.aborted) return { ok: false, code: 'no_answer' }
  const task = FileSystem.createUploadTask(
    `${base}${REMOTE_FILES_PATH}?terminal=${encodeURIComponent(terminalId)}`,
    f.uri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        authorization: `Bearer ${pairing.token}`,
        [FILE_NAME_HEADER]: encodeURIComponent(f.name)
      }
    },
    (d) => onProgress(d.totalBytesSent, d.totalBytesExpectedToSend)
  )
  const result = await runCancellable(task, () => task.uploadAsync(), signal)
  if (result === null) return { ok: false, code: 'no_answer' }
  if (result.status === 200) {
    try {
      const answer = UploadAnswerSchema.safeParse(JSON.parse(result.body))
      if (answer.success) return { ok: true, path: answer.data.path }
    } catch {
      // not JSON: a failure below
    }
    return { ok: false, code: 'internal' }
  }
  return {
    ok: false,
    code: bodyCode(result.body, UPLOAD_ERROR_CODES) ?? UPLOAD_STATUS[result.status] ?? 'internal'
  }
}

function headerOf(headers: Record<string, string> | undefined, name: string): string | null {
  const key = Object.keys(headers ?? {}).find((k) => k.toLowerCase() === name)
  return key === undefined ? null : ((headers ?? {})[key] ?? null)
}

export async function downloadOffer(
  offer: FileOffer,
  onProgress: Progress,
  signal: AbortSignal,
  native: FilesNative
): Promise<DownloadResult> {
  const fail: DownloadResult = { ok: false, code: 'no_answer' }
  const cacheDir = FileSystem.cacheDirectory
  if (signal.aborted || cacheDir === null) return fail
  const pairing = await loadPairing().catch(() => null)
  const base = pairing === null ? null : httpBase(pairing.url)
  // Re-checked: an abort while the pairing was read must start no download.
  if (pairing === null || base === null || signal.aborted) return fail
  const cacheUri = `${cacheDir}ft-${offer.id}`
  const task = FileSystem.createDownloadResumable(
    `${base}${REMOTE_FILES_PATH}/${offer.id}`,
    cacheUri,
    { headers: { authorization: `Bearer ${pairing.token}` } },
    (d) =>
      onProgress(
        d.totalBytesWritten,
        d.totalBytesExpectedToWrite > 0 ? d.totalBytesExpectedToWrite : offer.size
      )
  )
  try {
    const result = await runCancellable(task, () => task.downloadAsync(), signal)
    if (result === null) return fail
    if (result.status !== 200) {
      const body = await FileSystem.readAsStringAsync(cacheUri).catch(() => '')
      return {
        ok: false,
        code: bodyCode(body, DOWNLOAD_ERROR_CODES) ?? DOWNLOAD_STATUS[result.status] ?? 'no_answer'
      }
    }
    // An abort as the download ended saves nothing (the `finally` removes the cache copy).
    if (signal.aborted) return fail
    // The desktop sends octet-stream: the name's extension picks the type Android opens it with.
    const mime = mimeForDownload(headerOf(result.headers, 'content-type'), offer.name)
    try {
      return {
        ok: true,
        contentUri: await native.saveToDownloads(cacheUri, offer.name, mime),
        mime
      }
    } catch {
      return fail
    }
  } finally {
    await FileSystem.deleteAsync(cacheUri, { idempotent: true }).catch(() => undefined)
  }
}

/** Removes a picked or shared file's cache copy after its upload ends (`cacheCopy.ts` says which
 *  URIs it may touch). */
export function releasePickedCopy(uri: string, native: FilesNative | null): Promise<void> {
  return releaseCopy(uri, {
    cacheDir: FileSystem.cacheDirectory,
    native,
    deleteFile: (u) => FileSystem.deleteAsync(u, { idempotent: true })
  })
}
