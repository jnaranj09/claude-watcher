// The remote server's file routes (spec 2026-11-27-file-transfer). `remoteServer.ts` calls them
// after the Origin check and the device-token check, so a request that reaches here is the paired
// phone's:
//   - `POST /v1/remote/files?terminal=<terminalId>`: the body streams into the upload store; the
//     name rides `encodeURIComponent`-ed in `x-file-name`. A `content-length` over the cap is 413
//     before a body byte is read.
//   - `GET /v1/remote/files/<offerId>`: streams a file claude offered.
// NO `electron` import (layers guard). NEVER log a name, path, size, offer id or token: codes only.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { constants } from 'node:fs'
import { pipeline } from 'node:stream'
import { open, type FileHandle } from 'node:fs/promises'
import {
  FILE_MAX_BYTES,
  FILE_NAME_HEADER,
  FILE_NAME_MAX,
  type DownloadErrorCode,
  type UploadErrorCode
} from '../../shared/remote/files'
import { apiHeaders } from '../api/apiServer'
import type { OfferStore, UploadStore } from '../files/types'

const LOG = '[claude-watcher][remote]'
const OFFER_ID = /^[0-9a-f]{32}$/
/** Not on Windows (no such flag there): the symlink check is the offer store's re-check alone. */
const O_NOFOLLOW = constants.O_NOFOLLOW ?? 0

export interface RemoteFilesDeps {
  uploads: Pick<UploadStore, 'save'>
  offers: Pick<OfferStore, 'open'>
  /** The phone names a session by its terminal (it survives `/clear`); null when none runs. */
  sessionIdForTerminal(terminalId: string): string | null
}

const UPLOAD_STATUS: Record<UploadErrorCode, number> = {
  terminal_not_found: 404,
  too_large: 413,
  name_invalid: 400,
  disk_full: 507,
  internal: 500
}
const DOWNLOAD_STATUS: Record<DownloadErrorCode, number> = {
  offer_not_found: 404,
  file_gone: 410,
  too_large: 413
}

/** The remote server's JSON refusal: `{ error: { code } }`. */
export function writeRemoteError(
  res: ServerResponse,
  status: number,
  code: string,
  extra: Record<string, string> = {}
): void {
  // The client may be gone (an aborted upload): nothing to write to.
  if (res.headersSent || res.destroyed) return
  res.writeHead(status, apiHeaders('application/json', extra))
  res.end(JSON.stringify({ error: { code } }))
}

/** A refusal before the body was read: the connection closes after it, so an unread body of up
 *  to 50 MB is never drained. */
function refuseUnread(res: ServerResponse, status: number, code: string): void {
  writeRemoteError(res, status, code, { Connection: 'close' })
}

/** The decoded file name, or null when the header is missing, does not decode or is too long. */
function decodeName(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string' || header === '') return null
  let name: string
  try {
    name = decodeURIComponent(header)
  } catch {
    return null // a malformed escape is the answer, not a failure
  }
  return name === '' || name.length > FILE_NAME_MAX ? null : name
}

function declaredLength(header: string | undefined): number | null {
  return header !== undefined && /^\d+$/.test(header) ? Number(header) : null
}

export async function handleUpload(
  req: IncomingMessage,
  res: ServerResponse,
  deps: RemoteFilesDeps,
  log: (line: string) => void = () => {}
): Promise<void> {
  const terminalId = new URL(req.url ?? '/', 'http://remote.invalid').searchParams.get('terminal')
  const sessionId = terminalId ? deps.sessionIdForTerminal(terminalId) : null
  if (sessionId === null) {
    refuseUnread(res, 404, 'terminal_not_found')
    return
  }
  const name = decodeName(req.headers[FILE_NAME_HEADER])
  if (name === null) {
    refuseUnread(res, 400, 'name_invalid')
    return
  }
  const declared = declaredLength(req.headers['content-length'])
  if (declared !== null && declared > FILE_MAX_BYTES) {
    refuseUnread(res, 413, 'too_large')
    return
  }
  const out = await deps.uploads.save(sessionId, name, req, declared)
  if (!out.ok) {
    // The body may be unread (the store refused before its copy) or part-read (a chunked body
    // past the cap). The store never destroys an unread body, so this answer always goes out; it
    // carries `Connection: close`, so the connection ends after it.
    refuseUnread(res, UPLOAD_STATUS[out.code], out.code)
    return
  }
  // The client went away before the whole body came: whatever `save` says, this is no upload.
  if (!req.complete) {
    log(`${LOG} code=upload_aborted`)
    res.destroy()
    return
  }
  res.writeHead(200, apiHeaders('application/json'))
  res.end(JSON.stringify({ path: out.path }))
}

/** RFC 6266 / 5987: an ASCII fallback for old clients, and the exact name as `filename*`. */
function contentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, '_')
  const exact = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  )
  return `attachment; filename="${fallback}"; filename*=UTF-8''${exact}`
}

/** Opens the recorded path WITHOUT following a symlink, then requires the handle to be a regular
 *  file of the size `open()` checked: a file swapped between that check and this read is refused.
 *  The handle is returned open only on success. */
async function openChecked(
  path: string,
  size: number
): Promise<{ ok: true; handle: FileHandle } | { ok: false; code: 'file_gone' | 'too_large' }> {
  let handle: FileHandle
  try {
    handle = await open(path, constants.O_RDONLY | O_NOFOLLOW)
  } catch {
    return { ok: false, code: 'file_gone' } // gone, or a symlink (ELOOP): both are the answer
  }
  let code: 'file_gone' | 'too_large' | null = null
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) code = 'file_gone'
    else if (stat.size > FILE_MAX_BYTES) code = 'too_large'
    else if (stat.size !== size) code = 'file_gone'
  } catch {
    code = 'file_gone' // an fstat that fails is a file we cannot vouch for
  }
  if (code === null) return { ok: true, handle }
  await handle.close().catch(() => undefined)
  return { ok: false, code }
}

export async function handleDownload(
  _req: IncomingMessage,
  res: ServerResponse,
  offerId: string,
  deps: RemoteFilesDeps,
  log: (line: string) => void = () => {}
): Promise<void> {
  if (!OFFER_ID.test(offerId)) {
    writeRemoteError(res, 404, 'offer_not_found')
    return
  }
  const opened = deps.offers.open(offerId)
  if (!opened.ok) {
    writeRemoteError(res, DOWNLOAD_STATUS[opened.code], opened.code)
    return
  }
  const checked = await openChecked(opened.path, opened.size)
  if (!checked.ok) {
    log(`${LOG} code=download_${checked.code}`)
    writeRemoteError(res, DOWNLOAD_STATUS[checked.code], checked.code)
    return
  }
  const { handle } = checked
  // The phone went away while the file was being opened: the response is already closed, so
  // nothing below would ever close the handle (and `pipeline` refuses a destroyed destination).
  if (res.destroyed) {
    await handle.close().catch(() => undefined)
    return
  }
  res.writeHead(
    200,
    apiHeaders('application/octet-stream', {
      'Content-Length': String(opened.size),
      'Content-Disposition': contentDisposition(opened.name)
    })
  )
  if (opened.size === 0) {
    res.end()
    await handle.close().catch(() => undefined)
    return
  }
  // Stops at the checked size: a file that grows while it streams is cut, never over-sent.
  // `pipeline` destroys the stream (closing the handle) when either side ends early.
  pipeline(handle.createReadStream({ start: 0, end: opened.size - 1 }), res, (err) => {
    // The phone leaving mid-download is not a read failure.
    if (err && errnoCode(err) !== 'ERR_STREAM_PREMATURE_CLOSE') {
      log(`${LOG} code=download_read_failed`)
    }
  })
}

function errnoCode(err: unknown): string | undefined {
  return err instanceof Error && 'code' in err && typeof err.code === 'string'
    ? err.code
    : undefined
}
