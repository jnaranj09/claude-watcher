// Invariant I8 of phone tags (spec 2026-12-10 "Invariants"), the "does not fire" side the locked
// onChange tables leave open: a call that changes nothing tells no listener (each one would send the
// phone a needless `tags` or `past.changed` frame), and a same-length set that differs still fires.
// Both stores are the REAL ones.
import { describe, expect, it, vi } from 'vitest'
import { createTagsStore, type TagsStore } from './tags'
import { createPastSessionsStore, type PastSessionsStore } from './pastSessions'
import type { PastSession } from '../../shared/schemas/pastSession'

/** A tags store holding `t-new` (workspace `wsA`), with a write counter on its file. */
function tagsRig(): { store: TagsStore; writes: () => number } {
  let writes = 0
  const store = createTagsStore({
    log: () => undefined,
    newId: () => 't-new',
    blobStore: {
      read: () => undefined,
      write: () => {
        writes++
      },
      backup: () => undefined
    }
  })
  store.save({ name: 'billing', color: 'red', workspaceId: 'wsA' })
  return { store, writes: () => writes }
}

const RECORD: PastSession = {
  id: 'p1',
  name: 'billing api',
  cwd: '/home/op/work/api',
  workspaceId: 'default',
  tagIds: ['t1', 't2'],
  launchedAt: 100,
  endedAt: 200
}

function pastStoreWithRecord(): PastSessionsStore {
  const store = createPastSessionsStore({ log: () => undefined })
  store.archive(RECORD)
  return store
}

describe('TagsStore: a call that changes nothing does not fire', () => {
  it('save of the same name, colour and scope fires nothing and writes nothing', () => {
    const rig = tagsRig()
    const listener = vi.fn()
    rig.store.onChange(listener)
    const before = rig.writes()

    const result = rig.store.save({
      id: 't-new',
      name: 'billing',
      color: 'red',
      workspaceId: 'wsA'
    })

    expect(listener).not.toHaveBeenCalled()
    expect(rig.writes()).toBe(before)
    expect(result.saved).toEqual({ id: 't-new', name: 'billing', color: 'red', workspaceId: 'wsA' })
  })

  it.each([
    ['the name', { name: 'billing v2', color: 'red', workspaceId: 'wsA' }],
    ['the colour', { name: 'billing', color: 'teal', workspaceId: 'wsA' }],
    ['the scope', { name: 'billing', color: 'red', workspaceId: null }]
  ] as const)('save that changes only %s fires once', (_label, fields) => {
    const rig = tagsRig()
    const listener = vi.fn()
    rig.store.onChange(listener)

    rig.store.save({ id: 't-new', ...fields })

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('remove of an id the store does not hold fires nothing', () => {
    const rig = tagsRig()
    const listener = vi.fn()
    rig.store.onChange(listener)

    rig.store.remove('t-gone')

    expect(listener).not.toHaveBeenCalled()
  })

  it('removeByWorkspace of a workspace with no tag fires nothing', () => {
    const rig = tagsRig()
    const listener = vi.fn()
    rig.store.onChange(listener)

    expect(rig.store.removeByWorkspace('wsB')).toBe(0)
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('PastSessionsStore: a call that changes nothing does not fire', () => {
  it('remove of an id the store does not hold fires nothing', () => {
    const store = pastStoreWithRecord()
    const listener = vi.fn()
    store.onChange(listener)

    store.remove('p-gone')

    expect(listener).not.toHaveBeenCalled()
  })

  it('removeByWorkspace of a workspace with no record fires nothing', () => {
    const store = pastStoreWithRecord()
    const listener = vi.fn()
    store.onChange(listener)

    expect(store.removeByWorkspace('ws-empty')).toBe(0)
    expect(listener).not.toHaveBeenCalled()
  })

  it('setTags with a different set of the same length fires once', () => {
    const store = pastStoreWithRecord()
    const listener = vi.fn()
    store.onChange(listener)

    store.setTags('p1', ['t1', 't3'])

    expect(listener).toHaveBeenCalledTimes(1)
  })
})
