// The offers claude made to the phone (spec 2026-11-27-file-transfer §2, mockup G): each
// `files.offers` frame replaces the list; `pendingCount` counts a terminal's open offers not yet
// saved; a download runs outside any screen, a cancel drops it, and a saved file opens through
// Android's chooser with the type it was saved as.
import { beforeEach, describe, expect, it } from 'vitest'
import type { FileOffer } from '@shared/remote/files'
import type { MainFrame } from '@shared/remote/protocol'
import type { DownloadResult } from '../connection/files'
import { createFakeFilesNative } from '../connection/fakeFilesNative'
import type { FilesNative } from '../connection/filesNative'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindBoard } from './boardBinding'
import {
  applyOffers,
  cancelDownload,
  downloadLine,
  openSaved,
  sizeText,
  startDownload,
  useOffersStore,
  type Downloader
} from './offersStore'

const offer = (n: number, over: Partial<FileOffer> = {}): FileOffer => ({
  id: n.toString(16).padStart(32, '0'),
  terminalId: 't1',
  name: `f${n}.txt`,
  size: 10,
  offeredAt: 1,
  state: 'open',
  ...over
})

const A = offer(1)
const B = offer(2)

/** A download the test ends by hand. */
function controlled(): {
  run: Downloader
  progress: (done: number, total: number) => void
  finish: (r: DownloadResult) => void
  signal: () => AbortSignal | null
} {
  let onProgress: ((d: number, t: number) => void) | null = null
  let resolve: ((r: DownloadResult) => void) | null = null
  let seen: AbortSignal | null = null
  return {
    run: (_offer, p, signal) => {
      onProgress = p
      seen = signal
      return new Promise((r) => (resolve = r))
    },
    progress: (d, t) => onProgress?.(d, t),
    finish: (r) => resolve?.(r),
    signal: () => seen
  }
}

/** A download that saves at once, through the native's save (as `downloadOffer` does). */
const saving =
  (mime: string): Downloader =>
  async (o, _p, _s, native: FilesNative) => ({
    ok: true,
    contentUri: await native.saveToDownloads(`file:///cache/ft-${o.id}`, o.name, mime),
    mime
  })

const state = () => useOffersStore.getState()

beforeEach(() => {
  applyOffers([])
  useOffersStore.setState({ offers: [], downloads: {} })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
})

describe('offersStore', () => {
  it('a files.offers frame replaces the list', () => {
    const listeners = new Set<(f: MainFrame) => void>()
    const off = bindBoard({
      onFrame: (l) => {
        listeners.add(l)
        return () => listeners.delete(l)
      }
    })
    const emit = (f: MainFrame) => listeners.forEach((l) => l(f))
    emit({ type: 'files.offers', offers: [A, B] })
    expect(state().offers).toEqual([A, B])
    emit({ type: 'files.offers', offers: [B] })
    expect(state().offers).toEqual([B])
    off()
  })

  it('a socket that starts connecting empties the list (a stale list is never shown as live)', () => {
    const off = bindBoard({ onFrame: () => () => undefined })
    applyOffers([A])
    useConnectionStore.setState({ state: 'connecting' })
    expect(state().offers).toEqual([])
    off()
  })

  it('forTerminal keeps that terminal`s offers, in list order', () => {
    const other = offer(3, { terminalId: 't2' })
    applyOffers([A, other, B])
    expect(state().forTerminal('t1')).toEqual([A, B])
    expect(state().forTerminal('t2')).toEqual([other])
    expect(state().forTerminal('t9')).toEqual([])
  })

  it('pendingCount counts the open offers of that terminal not yet saved', async () => {
    const expired = offer(3, { state: 'expired' })
    const elsewhere = offer(4, { terminalId: 't2' })
    applyOffers([A, B, expired, elsewhere])
    expect(state().pendingCount('t1')).toBe(2)
    await startDownload(A, saving('text/plain'), createFakeFilesNative())
    expect(state().downloads[A.id]?.state).toBe('saved')
    expect(state().pendingCount('t1')).toBe(1)
    expect(state().pendingCount('t2')).toBe(1)
  })

  it('a download runs, reports its progress, then is saved with its content URI', async () => {
    applyOffers([A])
    const d = controlled()
    const done = startDownload(A, d.run, createFakeFilesNative())
    expect(state().downloads[A.id]).toEqual({ state: 'running', progress: 0 })
    d.progress(5, 10)
    expect(state().downloads[A.id]?.progress).toBe(0.5)
    d.finish({ ok: true, contentUri: 'content://d/1' })
    await done
    expect(state().downloads[A.id]).toMatchObject({ state: 'saved', contentUri: 'content://d/1' })
  })

  it('a second Download while one runs starts nothing', async () => {
    applyOffers([A])
    const d = controlled()
    let calls = 0
    const counting: Downloader = (...args) => {
      calls += 1
      return d.run(...args)
    }
    const first = startDownload(A, counting, createFakeFilesNative())
    void startDownload(A, counting, createFakeFilesNative())
    expect(calls).toBe(1)
    d.finish({ ok: true, contentUri: 'content://d/1' })
    await first
  })

  it('a failed download keeps its code; a gone file says so', async () => {
    applyOffers([A, B])
    await startDownload(
      A,
      () => Promise.resolve({ ok: false, code: 'no_answer' }),
      createFakeFilesNative()
    )
    await startDownload(
      B,
      () => Promise.resolve({ ok: false, code: 'file_gone' }),
      createFakeFilesNative()
    )
    expect(state().downloads[A.id]).toMatchObject({ state: 'failed', code: 'no_answer' })
    expect(downloadLine(state().downloads[A.id])).toBe('Could not download the file.')
    expect(downloadLine(state().downloads[B.id])).toBe('That file no longer exists.')
  })

  it('a save to Downloads that rejects (below Android 10) is a failed download', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    native.saveError = new Error('ERR_DOWNLOADS_UNSUPPORTED')
    await startDownload(A, saving('text/plain'), native)
    expect(downloadLine(state().downloads[A.id])).toBe('Could not download the file.')
  })

  it('a downloader that throws is a failed download, never an unhandled rejection', async () => {
    applyOffers([A])
    await startDownload(A, () => Promise.reject(new Error('boom')), createFakeFilesNative())
    expect(state().downloads[A.id]?.state).toBe('failed')
  })

  it('no native module: the download fails at once', async () => {
    applyOffers([A])
    await startDownload(A, saving('text/plain'), null)
    expect(state().downloads[A.id]?.state).toBe('failed')
  })

  it('an expired offer starts no download', async () => {
    const expired = offer(3, { state: 'expired' })
    applyOffers([expired])
    await startDownload(expired, saving('text/plain'), createFakeFilesNative())
    expect(state().downloads[expired.id]).toBeUndefined()
  })

  it('cancel aborts the download and drops its row state; its late answer changes nothing', async () => {
    applyOffers([A])
    const d = controlled()
    const done = startDownload(A, d.run, createFakeFilesNative())
    cancelDownload(A.id)
    expect(d.signal()?.aborted).toBe(true)
    expect(state().downloads[A.id]).toBeUndefined()
    d.finish({ ok: false, code: 'no_answer' })
    await done
    expect(state().downloads[A.id]).toBeUndefined()
  })

  it('an offer that leaves the list aborts its running download and drops its state', async () => {
    applyOffers([A, B])
    const d = controlled()
    const done = startDownload(A, d.run, createFakeFilesNative())
    await startDownload(B, saving('text/plain'), createFakeFilesNative())
    applyOffers([B])
    expect(d.signal()?.aborted).toBe(true)
    expect(state().downloads[A.id]).toBeUndefined()
    expect(state().downloads[B.id]?.state).toBe('saved')
    d.finish({ ok: true, contentUri: 'content://late' })
    await done
    expect(state().downloads[A.id]).toBeUndefined()
  })

  it('Open hands the saved URI to the chooser with the type it was saved as', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    await startDownload(A, saving('application/pdf'), native)
    expect(openSaved(A.id, native)).toBe(true)
    expect(native.opened).toEqual([
      { contentUri: 'content://media/external/downloads/1', mime: 'application/pdf' }
    ])
  })

  it('Open is false when the chooser does not start, when it throws, or with nothing saved', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    await startDownload(A, saving('text/plain'), native)
    native.openResult = false
    expect(openSaved(A.id, native)).toBe(false)
    const throwing = {
      ...native,
      openWith: () => {
        throw new Error('x')
      }
    }
    expect(openSaved(A.id, throwing)).toBe(false)
    expect(openSaved(B.id, createFakeFilesNative())).toBe(false)
    expect(openSaved(A.id, null)).toBe(false)
  })

  it('sizeText says KB under 1 MB, one decimal under 10 MB', () => {
    expect(sizeText(12 * 1024)).toBe('12 KB')
    expect(sizeText(10)).toBe('1 KB')
    expect(sizeText(28.1 * 1024 * 1024)).toBe('28 MB')
    expect(sizeText(2.5 * 1024 * 1024)).toBe('2.5 MB')
  })
})

describe('offersStore: the saved file', () => {
  it('Open uses the type the download returned, and the downloader gets the native itself', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    let seen: FilesNative | null = null
    await startDownload(
      A,
      (_o, _p, _s, n) => {
        seen = n
        return Promise.resolve({ ok: true, contentUri: 'content://d/1', mime: 'image/png' })
      },
      native
    )
    expect(seen).toBe(native)
    expect(openSaved(A.id, native)).toBe(true)
    expect(native.opened).toEqual([{ contentUri: 'content://d/1', mime: 'image/png' }])
  })

  it('a save that completes after the ✕ counts as saved (the file is in Downloads)', async () => {
    applyOffers([A])
    const d = controlled()
    const done = startDownload(A, d.run, createFakeFilesNative())
    cancelDownload(A.id)
    expect(state().downloads[A.id]).toBeUndefined()
    d.finish({ ok: true, contentUri: 'content://late', mime: 'text/plain' })
    await done
    expect(state().downloads[A.id]).toMatchObject({ state: 'saved', contentUri: 'content://late' })
    expect(state().pendingCount('t1')).toBe(0)
  })

  it('a late save after the ✕ stops a second Download started meanwhile (no duplicate)', async () => {
    applyOffers([A])
    const first = controlled()
    const second = controlled()
    const done = startDownload(A, first.run, createFakeFilesNative())
    cancelDownload(A.id)
    const again = startDownload(A, second.run, createFakeFilesNative())
    first.finish({ ok: true, contentUri: 'content://late', mime: 'text/plain' })
    await done
    expect(second.signal()?.aborted).toBe(true)
    expect(state().downloads[A.id]).toMatchObject({ state: 'saved', contentUri: 'content://late' })
    second.finish({ ok: true, contentUri: 'content://dup', mime: 'text/plain' })
    await again
    expect(state().downloads[A.id]?.contentUri).toBe('content://late')
  })

  it('a saved offer that later expires stays saved (Open stays reachable)', async () => {
    applyOffers([A])
    await startDownload(A, saving('text/plain'), createFakeFilesNative())
    applyOffers([{ ...A, state: 'expired' }])
    expect(state().downloads[A.id]?.state).toBe('saved')
  })

  it('sizeText says 0 bytes as 0 KB, never 1 KB', () => {
    expect(sizeText(0)).toBe('0 KB')
    expect(sizeText(1)).toBe('1 KB')
  })
})
