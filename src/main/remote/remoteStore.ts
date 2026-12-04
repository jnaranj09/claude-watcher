// The remote server's settings and its one paired device, in their OWN file (spec 2026-11-25 §5;
// technical-taste §6): `claude-watcher-remote.json` in userData, plain `fs` at mode 0600 the way
// `api/apiToken.ts` writes its file. Never in the settings blob (the renderer reads that).
//
//   { version: 1, enabled: false, port: null, device: { id, name, tokenSha256, pairedAt, lastSeenAt } | null }
//
// Only the device token's sha256 is stored (T-P2): a stolen file cannot connect. `port: null`
// means the profile's remote port.
//
// Write rules (storage health, `STORE_WRITE_FAILED`): a change the operator makes (`setEnabled`,
// `setDevice` — pair, replace, revoke) is UNDONE and throws when the disk refuses it, because a
// revoke that comes back at the next start is a lie. `touchLastSeen` keeps the change for this run
// and reports `write_failed`. A file that fails its schema is replaced by the defaults
// (`corrupt_reset`: the phone must pair again); an unreadable one reports `read_failed`.
//
// NEVER-LOG-THE-VALUE: only `code=` lines, never a path, a name or a hash.
// [.claude/rules/zod-boundaries.md; src/main/api/apiToken.ts]
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { STORE_WRITE_FAILED, type StorageProblemCode } from '../../shared/schemas/storageHealth'

export const REMOTE_FILENAME = 'claude-watcher-remote.json'
export const REMOTE_FILE_VERSION = 1

const DeviceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    tokenSha256: z.string().regex(/^[0-9a-f]{64}$/),
    pairedAt: z.number().int().nonnegative(),
    lastSeenAt: z.number().int().nonnegative()
  })
  .strict()

const RemoteFileSchema = z
  .object({
    version: z.literal(REMOTE_FILE_VERSION),
    enabled: z.boolean(),
    port: z.number().int().min(1024).max(65535).nullable(),
    device: DeviceSchema.nullable()
  })
  .strict()

export type RemoteDevice = z.infer<typeof DeviceSchema>
export type RemoteFile = z.infer<typeof RemoteFileSchema>

export interface RemoteStore {
  get(): RemoteFile
  /** Throws `store_write_failed` (and keeps the old value) when the file cannot be written. */
  setEnabled(enabled: boolean): void
  /** Pair, replace or (null) revoke the device. Same throw rule. */
  setDevice(device: RemoteDevice | null): void
  /** The device's last contact. Kept for this run if the write fails (reported `write_failed`). */
  touchLastSeen(at: number): void
}

const defaults = (): RemoteFile => ({
  version: REMOTE_FILE_VERSION,
  enabled: false,
  port: null,
  device: null
})

export function createRemoteStore(options: {
  /** `app.getPath('userData')`. */
  dir: string
  /** Storage health reporter (`storageHealth.reporterFor('remote')`). */
  report?: (code: StorageProblemCode) => void
  log?: (message: string) => void
}): RemoteStore {
  const log = options.log ?? ((m: string): void => console.warn(m))
  const report = options.report ?? ((): void => {})
  const path = join(options.dir, REMOTE_FILENAME)
  let state = load()

  function load(): RemoteFile {
    let text: string
    try {
      text = readFileSync(path, 'utf8')
    } catch (error) {
      // A missing file is a first run: no problem. Anything else is a disk problem to show.
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        log('[claude-watcher][remote] code=store_read_failed')
        report('read_failed')
      }
      return defaults()
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null // a syntax error: handled with a schema failure below, value never logged
    }
    const result = RemoteFileSchema.safeParse(parsed)
    if (!result.success) {
      log('[claude-watcher][remote] code=store_corrupt_reset')
      report('corrupt_reset')
      return defaults()
    }
    return result.data
  }

  function persist(next: RemoteFile): boolean {
    try {
      writeFileSync(path, JSON.stringify(next), { encoding: 'utf8', mode: 0o600 })
      // `mode` applies only on CREATE: tighten a file that was already there.
      chmodSync(path, 0o600)
      return true
    } catch {
      log('[claude-watcher][remote] code=store_write_failed')
      return false
    }
  }

  function commit(next: RemoteFile): void {
    if (!persist(next)) throw new Error(STORE_WRITE_FAILED)
    state = next
  }

  return {
    get: () => ({ ...state, device: state.device === null ? null : { ...state.device } }),
    setEnabled: (enabled) => commit({ ...state, enabled }),
    setDevice: (device) => commit({ ...state, device }),
    touchLastSeen(at) {
      if (state.device === null) return
      state = { ...state, device: { ...state.device, lastSeenAt: at } }
      if (!persist(state)) report('write_failed')
    }
  }
}
