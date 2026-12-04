// The offer store (spec 2026-11-27-file-transfer): files claude offers to the phone, kept in RAM.
// ONE realpath is both fenced (nothing inside `<userData>` but `<userData>/uploads/`) and recorded;
// `open()` re-runs the fence on a fresh realpath and requires it to equal the recorded one, so a
// file swapped for a symlink after the offer is refused. NEVER log a name, path or size.
import { basename, dirname, join, resolve, sep } from 'node:path'
import { constants } from 'node:fs'
import { FILE_MAX_BYTES, OFFER_TTL_MS, OFFERS_PER_SESSION } from '../../shared/remote/files'
import { FileOfferSchema } from '../../shared/remote/files'
import type { FileOffer } from '../../shared/remote/files'
import type { OfferStore } from './types'

/** The three fs calls the store makes. `realpath` must be the native one
 *  (`fs.realpathSync.native`): it returns the on-disk case, which the fence compares on a
 *  case-insensitive filesystem. */
export interface OfferFs {
  realpath: (path: string) => string
  stat: (path: string) => { isFile(): boolean; size: number }
  access: (path: string, mode: number) => void
}

interface Entry {
  id: string
  sessionId: string
  terminalId: string
  realPath: string
  name: string
  size: number
  offeredAt: number
}

type Checked =
  | { ok: true; real: string; size: number }
  | { ok: false; code: 'not_found' | 'not_a_file' | 'too_large' | 'not_allowed' }

function tryRealpath(fs: OfferFs, path: string): string | null {
  try {
    return fs.realpath(path)
  } catch {
    return null
  }
}

/** The real path of `userData`, resolved on every call. A missing folder (it may be created
 *  later under a symlinked ancestor) resolves its nearest existing ancestor and re-appends the
 *  rest; any other failure is `null` and the fence fails closed. */
function resolveUserData(fs: OfferFs, userData: string): string | null {
  const rest: string[] = []
  let current = resolve(userData)
  for (;;) {
    try {
      return join(fs.realpath(current), ...rest)
    } catch (err) {
      const parent = dirname(current)
      if (!(err instanceof Error && 'code' in err && err.code === 'ENOENT') || parent === current)
        return null
      rest.unshift(basename(current))
      current = parent
    }
  }
}

export function createOfferStore(opts: {
  now: () => number
  random: () => string
  userData: string
  fs: OfferFs
  /** Default `process.platform`; darwin and win32 compare the fence case-folded. */
  platform?: NodeJS.Platform
}): OfferStore {
  const { now, random, fs } = opts
  const entries: Entry[] = []
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null

  const platform = opts.platform ?? process.platform
  const folds = platform === 'darwin' || platform === 'win32'
  const fold = (p: string): string => (folds ? p.toLowerCase() : p)

  const isOpen = (e: Entry): boolean => now() < e.offeredAt + OFFER_TTL_MS
  const emit = (): void => {
    for (const l of [...listeners]) l()
  }

  /** Keeps at most `OFFERS_PER_SESSION` expired offers per session, the oldest go first: the
   *  phone's `files.offers` list stays bounded however long the app runs. True when one went. */
  function prune(): boolean {
    const expired = new Map<string, number>()
    let removed = false
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i]
      if (e === undefined || isOpen(e)) continue
      const seen = (expired.get(e.sessionId) ?? 0) + 1
      expired.set(e.sessionId, seen)
      if (seen <= OFFERS_PER_SESSION) continue
      entries.splice(i, 1)
      removed = true
    }
    return removed
  }

  function schedule(): void {
    if (timer !== null) clearTimeout(timer)
    timer = null
    const open = entries.filter(isOpen)
    if (open.length === 0) return
    const next = Math.min(...open.map((e) => e.offeredAt + OFFER_TTL_MS))
    timer = setTimeout(
      () => {
        timer = null
        prune()
        schedule()
        emit()
      },
      Math.max(0, next - now())
    )
    timer.unref()
  }

  function check(path: string): Checked {
    const real = tryRealpath(fs, path)
    if (real === null) return { ok: false, code: 'not_found' }
    const realUserData = resolveUserData(fs, opts.userData)
    if (realUserData === null) return { ok: false, code: 'not_allowed' }
    const target = fold(real)
    const base = fold(realUserData)
    if (
      (target === base || target.startsWith(base + sep)) &&
      !target.startsWith(fold(join(realUserData, 'uploads')) + sep)
    ) {
      return { ok: false, code: 'not_allowed' }
    }
    let st: ReturnType<OfferFs['stat']>
    try {
      st = fs.stat(real)
    } catch {
      return { ok: false, code: 'not_found' }
    }
    if (!st.isFile()) return { ok: false, code: 'not_a_file' }
    try {
      fs.access(real, constants.R_OK)
    } catch {
      return { ok: false, code: 'not_found' }
    }
    if (st.size > FILE_MAX_BYTES) return { ok: false, code: 'too_large' }
    return { ok: true, real, size: st.size }
  }

  const toOffer = (e: Entry): FileOffer => ({
    id: e.id,
    terminalId: e.terminalId,
    name: e.name,
    size: e.size,
    offeredAt: e.offeredAt,
    state: isOpen(e) ? 'open' : 'expired'
  })

  return {
    offer(sessionId, terminalId, absolutePath) {
      const checked = check(absolutePath)
      if (!checked.ok) return checked
      const openCount = entries.filter((e) => e.sessionId === sessionId && isOpen(e)).length
      if (openCount >= OFFERS_PER_SESSION) return { ok: false, code: 'offer_limit' }
      const entry: Entry = {
        id: random(),
        sessionId,
        terminalId,
        realPath: checked.real,
        name: basename(checked.real),
        size: checked.size,
        offeredAt: now()
      }
      // a record that does not parse is never stored; `not_allowed` is the controller's ruling
      if (!FileOfferSchema.safeParse(toOffer(entry)).success) {
        return { ok: false, code: 'not_allowed' }
      }
      entries.push(entry)
      prune()
      schedule()
      emit()
      return { ok: true, offer: toOffer(entry) }
    },
    open(offerId) {
      const entry = entries.find((e) => e.id === offerId)
      if (!entry || !isOpen(entry)) return { ok: false, code: 'offer_not_found' }
      const checked = check(entry.realPath)
      if (!checked.ok) {
        return { ok: false, code: checked.code === 'too_large' ? 'too_large' : 'file_gone' }
      }
      if (checked.real !== entry.realPath) return { ok: false, code: 'file_gone' }
      return { ok: true, path: checked.real, name: entry.name, size: checked.size }
    },
    list() {
      return entries.map(toOffer)
    },
    rebind(oldSessionId, newSessionId) {
      let moved = false
      for (const e of entries) {
        if (e.sessionId !== oldSessionId) continue
        e.sessionId = newSessionId
        moved = true
      }
      if (!moved) return
      prune()
      emit()
    },
    drop(sessionId) {
      let removed = false
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i]?.sessionId !== sessionId) continue
        entries.splice(i, 1)
        removed = true
      }
      if (!removed) return
      schedule()
      emit()
    },
    onChange(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
