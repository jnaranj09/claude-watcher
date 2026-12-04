import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import type { FileOffer } from '../../shared/remote/files'
import type { OfferStore, UploadStore } from './types'

// A tiny in-memory fake of each store interface: Tracks B and C build the real ones against
// these shapes, and this file is the types' first importer.
function fakeUploads(): UploadStore {
  const folders = new Map<string, string[]>()
  return {
    async save(sessionId, rawName) {
      if (rawName === '') return { ok: false, code: 'name_invalid' }
      const path = `/uploads/${sessionId}/${rawName}`
      folders.set(sessionId, [...(folders.get(sessionId) ?? []), path])
      return { ok: true, path }
    },
    rebind(oldId, newId) {
      folders.set(newId, folders.get(oldId) ?? [])
      folders.delete(oldId)
    },
    removeSessions(ids) {
      for (const id of ids) folders.delete(id)
    },
    root: () => '/uploads'
  } satisfies UploadStore
}

function fakeOffers(): OfferStore {
  const offers = new Map<string, FileOffer>()
  const listeners = new Set<() => void>()
  const changed = (): void => listeners.forEach((l) => l())
  return {
    offer(_sessionId, terminalId, absolutePath) {
      if (!absolutePath.startsWith('/')) return { ok: false, code: 'not_found' }
      const offer: FileOffer = {
        id: '0'.repeat(32),
        terminalId,
        name: absolutePath.split('/').pop() ?? 'file',
        size: 1,
        offeredAt: 0,
        state: 'open'
      }
      offers.set(offer.id, offer)
      changed()
      return { ok: true, offer }
    },
    open(offerId) {
      const offer = offers.get(offerId)
      if (offer === undefined) return { ok: false, code: 'offer_not_found' }
      return { ok: true, path: `/x/${offer.name}`, name: offer.name, size: offer.size }
    },
    list: () => [...offers.values()],
    rebind(oldId, newId) {
      for (const [id, offer] of offers) {
        if (offer.terminalId === oldId) offers.set(id, { ...offer, terminalId: newId })
      }
      changed()
    },
    drop() {
      offers.clear()
      changed()
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  } satisfies OfferStore
}

describe('store interfaces', () => {
  it('UploadStore: save, rebind, remove, root', async () => {
    const store = fakeUploads()
    const saved = await store.save('s1', 'a.txt', Readable.from([]), null)
    expect(saved).toEqual({ ok: true, path: '/uploads/s1/a.txt' })
    expect(await store.save('s1', '', Readable.from([]), 0)).toEqual({
      ok: false,
      code: 'name_invalid'
    })
    store.rebind('s1', 's2')
    store.removeSessions(['s2'])
    expect(store.root()).toBe('/uploads')
  })

  it('OfferStore: offer, open, list, onChange, drop', () => {
    const store = fakeOffers()
    let changes = 0
    const off = store.onChange(() => (changes += 1))
    const made = store.offer('s1', 't1', '/work/a.txt')
    expect(made.ok).toBe(true)
    expect(store.list()).toHaveLength(1)
    expect(store.open('0'.repeat(32))).toMatchObject({ ok: true, name: 'a.txt' })
    expect(store.open('f'.repeat(32))).toEqual({ ok: false, code: 'offer_not_found' })
    store.rebind('s1', 's2')
    store.drop('s2')
    off()
    expect(changes).toBe(3)
  })
})
