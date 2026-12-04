// A saved file the operator deleted from Downloads (owner report 2026-11-27): Open must not hand a
// dead URI to the chooser; the row goes back to `Download` with its own line.
import { beforeEach, describe, expect, it } from 'vitest'
import type { FileOffer } from '@shared/remote/files'
import { createFakeFilesNative } from '../connection/fakeFilesNative'
import type { FilesNative } from '../connection/filesNative'
import {
  applyOffers,
  downloadLine,
  openSaved,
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

beforeEach(() => {
  applyOffers([])
  useOffersStore.setState({ offers: [], downloads: {} })
})

describe('Open on a file deleted from Downloads', () => {
  it('does not open it, and the row offers Download again with the removed line', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    await startDownload(A, saving, native)
    native.removed.push('content://media/external/downloads/1')
    expect(openSaved(A.id, native)).toBe(true)
    expect(native.opened).toEqual([])
    const row = useOffersStore.getState().downloads[A.id]
    expect(row?.state).toBe('failed')
    expect(downloadLine(row)).toBe('The file was removed from Downloads.')
    expect(useOffersStore.getState().pendingCount('t1')).toBe(1)
  })

  it('a Download after that saves it again and Open opens the new file', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    await startDownload(A, saving, native)
    native.removed.push('content://media/external/downloads/1')
    openSaved(A.id, native)
    await startDownload(A, saving, native)
    expect(openSaved(A.id, native)).toBe(true)
    expect(native.opened).toEqual([
      { contentUri: 'content://media/external/downloads/2', mime: 'x/y' }
    ])
  })

  it('opens as before when the check itself throws (it cannot tell)', async () => {
    applyOffers([A])
    const native = createFakeFilesNative()
    await startDownload(A, saving, native)
    const unsure = {
      ...native,
      exists: () => {
        throw new Error('x')
      }
    }
    expect(openSaved(A.id, unsure)).toBe(true)
    expect(native.opened).toHaveLength(1)
  })
})
