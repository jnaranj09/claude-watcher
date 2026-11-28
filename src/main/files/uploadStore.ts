// The upload store (spec 2026-11-27-file-transfer): files the phone sends to the desktop land in
// `<dir>/uploads/<sessionId>/<stamp>-<safeName>`, streamed into a `.part` and renamed on success.
// A small index (`<dir>/claude-watcher-uploads.json`, store `uploads`) lists each session's
// folders so a deleted session takes its uploads with it. NEVER log a name, path or size: codes
// only.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { open, rename, unlink, type FileHandle } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import { FILE_MAX_BYTES } from '../../shared/remote/files'
import type { StorageProblemCode } from '../../shared/schemas/storageHealth'
import {
  loadPersistedOrReset,
  storageCodeForLoad,
  type PersistedBlobStore
} from '../persistence/persistedBlob'
import type { UploadStore } from './types'

const LOG_PREFIX = '[claude-watcher][uploads]'
const INDEX_FILE = 'claude-watcher-uploads.json'
const INDEX_VERSION = 1
const NAME_MAX = 120
/** What a folder name in the index can be (see `folderFor`): a tampered index can never reach
 *  outside `uploads/`. */
const FOLDER_PATTERN = /^[A-Za-z0-9_-]{1,100}$/
/** A temp file ends in this; `safeName` output never does. */
const PART_SUFFIX = '.part'

const IndexSchema = z
  .object({
    version: z.literal(INDEX_VERSION),
    sessions: z.record(z.string(), z.array(z.string().regex(FOLDER_PATTERN)))
  })
  .strict()
type UploadIndex = z.infer<typeof IndexSchema>

export interface UploadStoreOptions {
  /** The userData folder: holds `uploads/` and the index file. */
  dir: string
  now: () => number
  report: (code: StorageProblemCode) => void
  log: (line: string) => void
}

/** The file name claude gets: no folder part, only `[A-Za-z0-9._-]`, no leading dot, at most
 *  `NAME_MAX` characters keeping the extension. null when nothing is left. */
export function safeName(raw: string): string | null {
  const base = raw.slice(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1)
  if (base === '') return null
  const name = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\./, '_')
  const cut = name.length <= NAME_MAX ? name : cutKeepingExtension(name)
  // A final name never ends in the temp suffix, so the startup sweep cannot match an upload. The
  // `_` can push a cut name one past the cap: cut again, keeping `.part_` as the extension.
  if (!cut.endsWith(PART_SUFFIX)) return cut
  const rewritten = `${cut}_`
  return rewritten.length <= NAME_MAX ? rewritten : cutKeepingExtension(rewritten)
}

function cutKeepingExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && name.length - dot <= 20 ? name.slice(dot) : ''
  return name.slice(0, NAME_MAX - ext.length) + ext
}

/** Stops reading a body past the cap. Only there: a refusal before or outside the copy leaves the
 *  body alone, since destroying an HTTP request kills its socket and the caller could no longer
 *  answer (the remote route ends the connection itself after its refusal). */
function destroyBody(body: NodeJS.ReadableStream): void {
  if ('destroy' in body && typeof body.destroy === 'function') body.destroy()
}

/** The folder for a session id: the id itself when it is a plain token, else a hash of it. */
function folderFor(sessionId: string): string {
  return /^[A-Za-z0-9_-]{1,100}$/.test(sessionId)
    ? sessionId
    : createHash('sha256').update(sessionId).digest('hex').slice(0, 32)
}

function fsBlobStore(dir: string, now: () => number): PersistedBlobStore<UploadIndex> {
  const file = join(dir, INDEX_FILE)
  return {
    read(): unknown {
      if (!existsSync(file)) return undefined
      const text = readFileSync(file, 'utf8')
      try {
        return JSON.parse(text)
      } catch {
        // Not JSON: hand the text on so the schema refuses it and the corrupt path runs.
        return text
      }
    },
    write(value): void {
      mkdirSync(dir, { recursive: true })
      const tmp = `${file}.tmp`
      writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 })
      renameSync(tmp, file)
    },
    backup(): void {
      renameSync(file, join(dir, `${INDEX_FILE.replace(/\.json$/, '')}.corrupt-${now()}.json`))
    }
  }
}

/** The errno code of a failed fs call, or undefined. */
function errnoCode(err: unknown): string | undefined {
  return err instanceof Error && 'code' in err && typeof err.code === 'string'
    ? err.code
    : undefined
}

/** Writes the stream into the open file. false when it passed the cap. A stream error throws;
 *  the caller owns the handle and closes it on every path. */
async function copyCapped(body: NodeJS.ReadableStream, handle: FileHandle): Promise<boolean> {
  let total = 0
  for await (const chunk of body) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    total += buf.length
    if (total > FILE_MAX_BYTES) return false
    await handle.write(buf)
  }
  return true
}

export function createUploadStore(options: UploadStoreOptions): UploadStore {
  const { dir, now, report, log } = options
  const root = join(dir, 'uploads')
  const blobStore = fsBlobStore(dir, now)
  const folders = new Map<string, string[]>()

  const loaded = loadPersistedOrReset<UploadIndex>({
    blobStore,
    parse: (raw) => IndexSchema.parse(raw),
    fallback: () => ({ version: INDEX_VERSION, sessions: {} }),
    onProblem: (code) => {
      log(`${LOG_PREFIX} code=uploads_${code}`)
      report(storageCodeForLoad(code))
    }
  })
  for (const [id, list] of Object.entries(loaded.sessions)) folders.set(id, [...list])
  makeRoot()
  sweepParts()

  /** The root exists from the start: every spawn with the phone remote on names it in `--add-dir`
   *  before any upload. Same mode as a save makes it with. A failure never stops the app: a save
   *  tries again, and its own failure is the phone's answer. */
  function makeRoot(): void {
    try {
      mkdirSync(root, { recursive: true, mode: 0o700 })
      chmodSync(root, 0o700)
    } catch {
      log(`${LOG_PREFIX} code=uploads_root_failed`)
    }
  }

  function sweepParts(): void {
    try {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        for (const name of readdirSync(join(root, entry.name))) {
          if (name.endsWith(PART_SUFFIX)) rmSync(join(root, entry.name, name), { force: true })
        }
      }
    } catch (err) {
      // No uploads folder yet is the normal first run.
      if (errnoCode(err) !== 'ENOENT') log(`${LOG_PREFIX} code=uploads_sweep_failed`)
    }
  }

  function persistOrReport(): void {
    try {
      blobStore.write({ version: INDEX_VERSION, sessions: Object.fromEntries(folders) })
    } catch {
      log(`${LOG_PREFIX} code=uploads_write_failed`)
      report('write_failed')
    }
  }

  function remember(sessionId: string, folder: string): void {
    const list = folders.get(sessionId) ?? []
    if (list.includes(folder)) return
    folders.set(sessionId, [...list, folder])
    persistOrReport()
  }

  function pickName(folderPath: string, safe: string): string {
    let stamp = now()
    const taken = (n: number): boolean => {
      const path = join(folderPath, `${n.toString(36)}-${safe}`)
      return existsSync(path) || existsSync(`${path}${PART_SUFFIX}`)
    }
    while (taken(stamp)) stamp += 1
    return `${stamp.toString(36)}-${safe}`
  }

  async function save(
    sessionId: string,
    rawName: string,
    body: NodeJS.ReadableStream,
    declaredLength: number | null
  ): ReturnType<UploadStore['save']> {
    const safe = safeName(rawName)
    // A refusal returns its code and leaves the unread body to the caller.
    if (safe === null) return { ok: false, code: 'name_invalid' }
    if (declaredLength !== null && declaredLength > FILE_MAX_BYTES) {
      return { ok: false, code: 'too_large' }
    }
    const folder = folderFor(sessionId)
    const folderPath = join(root, folder)
    let part: string | null = null
    let handle: FileHandle | null = null
    try {
      mkdirSync(root, { recursive: true, mode: 0o700 })
      chmodSync(root, 0o700)
      mkdirSync(folderPath, { recursive: true, mode: 0o700 })
      chmodSync(folderPath, 0o700)
      const finalName = pickName(folderPath, safe)
      const finalPath = join(folderPath, finalName)
      const partPath = `${finalPath}${PART_SUFFIX}`
      handle = await open(partPath, 'wx', 0o600)
      part = partPath
      const fits = await copyCapped(body, handle)
      // Closed before anything else can throw; the catch below closes it on every other path.
      const written = handle
      handle = null
      await written.close()
      if (!fits) {
        destroyBody(body)
        await unlink(partPath)
        part = null
        return { ok: false, code: 'too_large' }
      }
      await rename(partPath, finalPath)
      part = null
      remember(sessionId, folder)
      return { ok: true, path: finalPath }
    } catch (err) {
      if (handle !== null) await handle.close().catch(() => undefined)
      if (part !== null) rmSync(part, { force: true })
      const code = errnoCode(err)
      if (code === 'ENOSPC' || code === 'EDQUOT') {
        log(`${LOG_PREFIX} code=uploads_disk_full`)
        return { ok: false, code: 'disk_full' }
      }
      log(`${LOG_PREFIX} code=uploads_save_failed`)
      return { ok: false, code: 'internal' }
    }
  }

  function rebind(oldSessionId: string, newSessionId: string): void {
    const moved = folders.get(oldSessionId)
    if (moved === undefined || oldSessionId === newSessionId) return
    folders.delete(oldSessionId)
    const kept = folders.get(newSessionId) ?? []
    folders.set(newSessionId, [...kept, ...moved.filter((f) => !kept.includes(f))])
    persistOrReport()
  }

  function removeSessions(sessionIds: readonly string[]): void {
    let changed = false
    for (const id of sessionIds) {
      const list = folders.get(id)
      if (list === undefined) continue
      for (const folder of list) {
        try {
          if (FOLDER_PATTERN.test(folder)) {
            rmSync(join(root, folder), { recursive: true, force: true })
          }
        } catch {
          log(`${LOG_PREFIX} code=uploads_remove_failed`)
        }
      }
      folders.delete(id)
      changed = true
    }
    if (changed) persistOrReport()
  }

  return { save, rebind, removeSessions, root: () => root }
}
