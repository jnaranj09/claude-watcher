// The files claude offered to the phone (spec 2026-11-27-file-transfer §2, mockup G). `offers` is
// the last `files.offers` frame (each frame REPLACES the list; `boardBinding.ts` feeds it), and
// `downloads` is what this phone did with each offer: running, saved to Downloads (with its
// `content://` URI and the type it was saved as, for Open) or failed. View-state in the phone's
// memory, except the saved rows: `persistSaved` writes them to `savedFiles.ts` and `hydrateSaved`
// brings them back on start, so Open survives an app restart or update. Downloads run outside any
// screen, so closing the sheet does not stop them; a cancel, or the offer leaving the list, aborts
// one.
import { create } from 'zustand'
import type { FileOffer } from '@shared/remote/files'
import type { DownloadResult } from '../connection/files'
import type { FilesNative } from '../connection/filesNative'
import type { SavedRecord } from '../connection/savedFiles'
import { WORDS } from '../copy'
import { mb } from './composeModel'

export type DownloadFailCode = Extract<DownloadResult, { ok: false }>['code']

export interface Download {
  state: 'running' | 'saved' | 'failed'
  /** Done so far, 0..1. */
  progress: number
  /** The file in Downloads, once saved. */
  contentUri?: string
  /** The type it was saved as, once saved (Open passes it to the chooser). */
  mime?: string
  /** Why it failed, once failed; `removed`: it was saved, then deleted from Downloads. */
  code?: DownloadFailCode | 'removed'
}

interface OffersState {
  offers: FileOffer[]
  downloads: Record<string, Download>
  /** The offers of one terminal, in list order. */
  forTerminal: (terminalId: string) => FileOffer[]
  /** One terminal's open offers not yet saved: the Files icon's badge. */
  pendingCount: (terminalId: string) => number
}

export const useOffersStore = create<OffersState>((_set, get) => ({
  offers: [],
  downloads: {},
  forTerminal: (terminalId) => get().offers.filter((o) => o.terminalId === terminalId),
  pendingCount: (terminalId) => {
    const { offers, downloads } = get()
    return offers.filter(
      (o) => o.terminalId === terminalId && o.state === 'open' && downloads[o.id]?.state !== 'saved'
    ).length
  }
}))

/** `downloadOffer`'s shape (`connection/files.ts`); tests pass their own. */
export type Downloader = (
  offer: FileOffer,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
  native: FilesNative
) => Promise<DownloadResult>

/** The running downloads' aborts, by offer id. */
const running = new Map<string, AbortController>()

function abort(offerId: string): void {
  running.get(offerId)?.abort()
  running.delete(offerId)
}

function setDownload(offerId: string, download: Download | null): void {
  useOffersStore.setState((s) => {
    const downloads = { ...s.downloads }
    if (download === null) delete downloads[offerId]
    else downloads[offerId] = download
    return { downloads }
  })
}

/** A `files.offers` frame: the list is replaced. A download whose offer left the list, or is no
 *  longer open, is aborted; the state of an offer that left the list is dropped. */
export function applyOffers(offers: FileOffer[]): void {
  const byId = new Map(offers.map((o) => [o.id, o]))
  for (const id of [...running.keys()]) {
    if (byId.get(id)?.state !== 'open') {
      abort(id)
      setDownload(id, null)
    }
  }
  useOffersStore.setState((s) => ({
    offers,
    downloads: Object.fromEntries(Object.entries(s.downloads).filter(([id]) => byId.has(id)))
  }))
}

/** A socket starts connecting: the list is not live any more (the next frame refills it). What was
 *  saved is kept, so `Open` comes back with the offer. */
export function clearOffers(): void {
  useOffersStore.setState({ offers: [] })
}

/** The saved rows, as `savedFiles.ts` stores them. */
function savedRecord(downloads: Record<string, Download>): SavedRecord {
  const record: SavedRecord = {}
  for (const [id, d] of Object.entries(downloads)) {
    if (d.state === 'saved' && d.contentUri !== undefined)
      record[id] = { contentUri: d.contentUri, mime: d.mime ?? 'application/octet-stream' }
  }
  return record
}

/** On start: the files saved before the app restarted come back as saved rows. A row this run
 *  already has wins. An entry whose offer the desktop no longer lists is dropped by the next
 *  `files.offers` frame, as any row is. */
export function hydrateSaved(record: SavedRecord): void {
  useOffersStore.setState((s) => {
    const downloads = { ...s.downloads }
    for (const [id, saved] of Object.entries(record)) {
      downloads[id] ??= { state: 'saved', progress: 1, ...saved }
    }
    return { downloads }
  })
}

/** Writes the saved rows each time they change (a save, a removed file, a pruned offer). Start it
 *  after `hydrateSaved`, so an early change never overwrites the record before it was read.
 *  Returns the unsubscribe. */
export function persistSaved(write: (record: SavedRecord) => void): () => void {
  let last = JSON.stringify(savedRecord(useOffersStore.getState().downloads))
  return useOffersStore.subscribe((s) => {
    const record = savedRecord(s.downloads)
    const text = JSON.stringify(record)
    if (text === last) return
    last = text
    write(record)
  })
}

/** The native module, set once by `App.tsx` (`createFilesNative()`); null in tests and until set. */
let filesNativeModule: FilesNative | null = null

export function setFilesNative(native: FilesNative): void {
  filesNativeModule = native
}

export function filesNative(): FilesNative | null {
  return filesNativeModule
}

/** Starts one download of an open offer (a second one while it runs starts nothing). Never
 *  rejects. A save that completes after the ✕ still counts: the file is in Downloads, so the row
 *  shows `Open`, and a second download started meanwhile is stopped (no duplicate). */
export async function startDownload(
  offer: FileOffer,
  download: Downloader,
  native: FilesNative | null
): Promise<void> {
  if (offer.state !== 'open' || running.has(offer.id)) return
  if (native === null) {
    setDownload(offer.id, { state: 'failed', progress: 0, code: 'no_answer' })
    return
  }
  const controller = new AbortController()
  running.set(offer.id, controller)
  const live = (): boolean => running.get(offer.id) === controller && !controller.signal.aborted
  setDownload(offer.id, { state: 'running', progress: 0 })
  const result = await download(
    offer,
    (done, total) => {
      if (live())
        setDownload(offer.id, { state: 'running', progress: total > 0 ? done / total : 0 })
    },
    controller.signal,
    native
  ).catch((): DownloadResult => ({ ok: false, code: 'no_answer' }))
  if (!live()) {
    // Cancelled (or pruned) while it ran. A file that reached Downloads anyway is saved, as long
    // as its offer is still listed and nothing was saved for it first.
    const { offers, downloads } = useOffersStore.getState()
    if (!result.ok || !offers.some((o) => o.id === offer.id)) return
    if (downloads[offer.id]?.state === 'saved') return
    abort(offer.id)
    setDownload(offer.id, savedDownload(result))
    return
  }
  running.delete(offer.id)
  setDownload(
    offer.id,
    result.ok ? savedDownload(result) : { state: 'failed', progress: 0, code: result.code }
  )
}

function savedDownload(result: Extract<DownloadResult, { ok: true }>): Download {
  return {
    state: 'saved',
    progress: 1,
    contentUri: result.contentUri,
    mime: result.mime ?? 'application/octet-stream'
  }
}

/** The ✕: aborts the download; the row offers `Download` again. */
export function cancelDownload(offerId: string): void {
  if (!running.has(offerId)) return
  abort(offerId)
  setDownload(offerId, null)
}

/** How long the `removed` line shows before the row is a plain `Download` row again. */
export const REMOVED_LINE_MS = 5000

/** Open: hands the saved file to Android's chooser. False when nothing is saved, or the chooser
 *  did not start (or threw): the row shows `Could not open the file.`. A file deleted from
 *  Downloads since is not opened: its row turns failed (`removed`), which shows its own line and
 *  `Download` again, so this returns true; the line goes after `REMOVED_LINE_MS`. */
export function openSaved(offerId: string, native: FilesNative | null): boolean {
  const saved = useOffersStore.getState().downloads[offerId]
  if (native === null || saved?.state !== 'saved' || saved.contentUri === undefined) return false
  if (!stillSaved(native, saved.contentUri)) {
    const removed: Download = { state: 'failed', progress: 0, code: 'removed' }
    setDownload(offerId, removed)
    // The line is a notice, not a lasting error: it goes after a few seconds, unless something
    // changed the row meanwhile (a new Download).
    setTimeout(() => {
      if (useOffersStore.getState().downloads[offerId] === removed) setDownload(offerId, null)
    }, REMOVED_LINE_MS)
    return true
  }
  try {
    return native.openWith(saved.contentUri, saved.mime ?? 'application/octet-stream')
  } catch {
    return false
  }
}

/** Whether the saved file is still in Downloads; true when native cannot tell, so Open tries. */
function stillSaved(native: FilesNative, contentUri: string): boolean {
  try {
    return native.exists(contentUri)
  } catch {
    console.warn('[files] code=exists_check_failed')
    return true
  }
}

/** The one line a failed download shows; null for any other row. */
export function downloadLine(download: Download | undefined): string | null {
  if (download?.state !== 'failed') return null
  if (download.code === 'removed') return WORDS.fileRemoved
  return download.code === 'file_gone' ? WORDS.fileGone : WORDS.downloadFailed
}

const KB = 1024

/** A row's size: `0 KB` for an empty file, `12 KB` under 1 MB (at least `1 KB` once it holds a
 *  byte), then `2.5 MB` (one decimal under 10 MB), `28 MB`. */
export function sizeText(bytes: number): string {
  if (bytes >= KB * KB) return WORDS.sizeMb(mb(bytes))
  const kb = bytes <= 0 ? 0 : Math.max(1, Math.round(bytes / KB))
  return WORDS.sizeKb(String(kb))
}
