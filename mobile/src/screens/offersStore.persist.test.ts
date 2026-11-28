// Saved files survive an app restart or update (owner report 2026-11-28): the saved rows are
// written each time they change and come back on start, so Open still works.
import { beforeEach, describe, expect, it } from 'vitest'
import type { FileOffer } from '@shared/remote/files'
import { createFakeFilesNative } from '../connection/fakeFilesNative'
import type { FilesNative } from '../connection/filesNative'
import type { SavedRecord } from '../connection/savedFiles'
import {
  applyOffers,
  hydrateSaved,
  openSaved,
  persistSaved,
  startDownload,
  useOffersStore,
  type Downloader
} from './offersStore'

const offer = (n: number): FileOffer => ({
  id: n.toString(16).padStart(32, '0'),
  terminalId: 't1',
  name: `f${n}.apk`,
  size: 10,
  offeredAt: 1,
  state: 'open'
})
const A = offer(1)
const B = offer(2)

const saving: Downloader = async (o, _p, _s, native: FilesNative) => ({
  ok: true,
  contentUri: await native.saveToDownloads(`file:///cache/ft-${o.id}`, o.name, 'x/y'),
  mime: 'x/y'
})

/** Starts writing; returns each record written. */
function recording(): { records: SavedRecord[]; stop: () => void } {
  const records: SavedRecord[] = []
  const stop = persistSaved((r) => records.push(r))
  return { records, stop }
}

beforeEach(() => {
  applyOffers([])
  useOffersStore.setState({ offers: [], downloads: {} })
})

describe('saved files across a restart', () => {
  it('a saved file is written, comes back after a restart, and Open opens the same file', async () => {
    const { records, stop } = recording()
    applyOffers([A])
    await startDownload(A, saving, createFakeFilesNative())
    stop()
    const record = records.at(-1) ?? {}
    expect(record).toEqual({
      [A.id]: { contentUri: 'content://media/external/downloads/1', mime: 'x/y' }
    })
    // The restart: memory is empty, the record comes back, then the desktop lists the offer again.
    useOffersStore.setState({ offers: [], downloads: {} })
    hydrateSaved(record)
    applyOffers([A])
    const native = createFakeFilesNative()
    expect(openSaved(A.id, native)).toBe(true)
    expect(native.opened).toEqual([
      { contentUri: 'content://media/external/downloads/1', mime: 'x/y' }
    ])
  })

  it('a running or failed row is never written', async () => {
    const { records, stop } = recording()
    applyOffers([A, B])
    void startDownload(A, () => new Promise(() => undefined), createFakeFilesNative())
    await startDownload(
      B,
      () => Promise.resolve({ ok: false, code: 'no_answer' }),
      createFakeFilesNative()
    )
    stop()
    expect(records).toEqual([])
  })

  it('an offer that leaves the list drops its entry from the record', async () => {
    applyOffers([A, B])
    await startDownload(A, saving, createFakeFilesNative())
    await startDownload(B, saving, createFakeFilesNative())
    const { records, stop } = recording()
    applyOffers([B])
    stop()
    expect(Object.keys(records.at(-1) ?? {})).toEqual([B.id])
  })

  it('a file found removed on Open drops its entry from the record', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    await startDownload(A, saving, native)
    const { records, stop } = recording()
    native.removed.push('content://media/external/downloads/1')
    openSaved(A.id, native)
    stop()
    expect(records.at(-1)).toEqual({})
  })

  it('hydrate never overwrites a row this run already has', async () => {
    applyOffers([A])
    await startDownload(A, saving, createFakeFilesNative())
    hydrateSaved({ [A.id]: { contentUri: 'content://old', mime: 'x/y' } })
    expect(useOffersStore.getState().downloads[A.id]?.contentUri).toBe(
      'content://media/external/downloads/1'
    )
  })
})
