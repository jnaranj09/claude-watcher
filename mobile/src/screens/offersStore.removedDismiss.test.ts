// The `removed` line (owner report 2026-11-28) is a notice: it goes by itself after a few
// seconds, and the row stays a `Download` row.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileOffer } from '@shared/remote/files'
import { createFakeFilesNative } from '../connection/fakeFilesNative'
import type { FilesNative } from '../connection/filesNative'
import {
  applyOffers,
  downloadLine,
  openSaved,
  REMOVED_LINE_MS,
  startDownload,
  useOffersStore,
  type Downloader
} from './offersStore'

const A: FileOffer = {
  id: '1'.padStart(32, '0'),
  terminalId: 't1',
  name: 'app-release.apk',
  size: 10,
  offeredAt: 1,
  state: 'open'
}

const saving: Downloader = async (o, _p, _s, native: FilesNative) => ({
  ok: true,
  contentUri: await native.saveToDownloads(`file:///cache/ft-${o.id}`, o.name, 'x/y'),
  mime: 'x/y'
})

const row = () => useOffersStore.getState().downloads[A.id]

beforeEach(() => {
  vi.useFakeTimers()
  applyOffers([])
  useOffersStore.setState({ offers: [], downloads: {} })
})

afterEach(() => {
  vi.useRealTimers()
})

async function removedRow(): Promise<ReturnType<typeof createFakeFilesNative>> {
  applyOffers([A])
  const native = createFakeFilesNative()
  await startDownload(A, saving, native)
  native.removed.push('content://media/external/downloads/1')
  openSaved(A.id, native)
  return native
}

describe('the removed line goes by itself', () => {
  it('shows until REMOVED_LINE_MS, then the row has no line and still offers Download', async () => {
    await removedRow()
    vi.advanceTimersByTime(REMOVED_LINE_MS - 1)
    expect(downloadLine(row())).toBe('The file was removed from Downloads.')
    vi.advanceTimersByTime(1)
    expect(row()).toBeUndefined()
    expect(downloadLine(row())).toBeNull()
    expect(useOffersStore.getState().pendingCount('t1')).toBe(1)
  })

  it('a Download started before the timer ends is not cleared by it', async () => {
    const native = await removedRow()
    await startDownload(A, saving, native)
    vi.advanceTimersByTime(REMOVED_LINE_MS)
    expect(row()?.state).toBe('saved')
  })
})
