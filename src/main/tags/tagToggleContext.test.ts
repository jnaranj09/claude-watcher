// The phone's tag write binding (`buildTagToggle`): `live` writes the hub and `past` writes the Past
// store, never the other way round, and no hub answers `session_not_found`. The live side is a fake
// hub over a map; the Past side is the REAL store over a blob that keeps nothing.
import { describe, expect, it } from 'vitest'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { createPastSessionsStore, type PastSessionsBlobStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import type { SessionHub } from '../hub/sessionHub'
import type { Tag } from '../../shared/schemas/tag'
import { buildTagToggle } from './tagToggleContext'

const WS = 'wsA'
const GLOBAL_TAG: Tag = { id: 'g', name: 'global', color: 'red', workspaceId: null }
const tags: Pick<TagsStore, 'get'> = { get: (id) => (id === GLOBAL_TAG.id ? GLOBAL_TAG : null) }

type FakeHub = Pick<SessionHub, 'sessionOf' | 'setTagsLaunched'>

/** A board with one live card per id; every write is kept. */
function fakeHub(ids: string[]): { hub: FakeHub; writes: Array<{ id: string; tagIds: string[] }> } {
  const board = new Map(ids.map((id) => [id, [] as string[]]))
  const writes: Array<{ id: string; tagIds: string[] }> = []
  return {
    writes,
    hub: {
      sessionOf: (id) => {
        const tagIds = board.get(id)
        return tagIds === undefined
          ? undefined
          : launchedSession(id, { workspaceId: WS, tagIds: [...tagIds] })
      },
      setTagsLaunched: (id, tagIds) => {
        writes.push({ id, tagIds: [...tagIds] })
        board.set(id, [...tagIds])
      }
    }
  }
}

/** The real Past store holding one ended record per id. */
function pastStore(ids: string[]): ReturnType<typeof createPastSessionsStore> {
  const blobStore: PastSessionsBlobStore = {
    read: () => undefined,
    write: () => undefined,
    backup: () => undefined
  }
  const store = createPastSessionsStore({ blobStore, log: () => undefined })
  for (const id of ids) {
    store.archive({
      id,
      name: 'billing api',
      cwd: '/home/op/work/api',
      workspaceId: WS,
      tagIds: [],
      launchedAt: 100,
      endedAt: 200
    })
  }
  return store
}

describe('buildTagToggle', () => {
  it('live writes the live card on the hub and leaves the Past store alone', () => {
    // The same id on both sides: only the side that was asked may change.
    const rig = fakeHub(['s1'])
    const store = pastStore(['s1'])
    const toggle = buildTagToggle({
      hub: () => rig.hub,
      pastSessions: () => store,
      tags: () => tags
    })

    expect(toggle.live({ id: 's1', tagId: 'g', on: true })).toEqual({ ok: true, tagIds: ['g'] })
    expect(rig.writes).toEqual([{ id: 's1', tagIds: ['g'] }])
    expect(store.get('s1')?.tagIds).toEqual([])
  })

  it('past writes the ended record in the store and leaves the hub alone', () => {
    const rig = fakeHub(['p1'])
    const store = pastStore(['p1'])
    const toggle = buildTagToggle({
      hub: () => rig.hub,
      pastSessions: () => store,
      tags: () => tags
    })

    expect(toggle.past({ id: 'p1', tagId: 'g', on: true })).toEqual({ ok: true, tagIds: ['g'] })
    expect(store.get('p1')?.tagIds).toEqual(['g'])
    expect(rig.writes).toEqual([])
  })

  it('live with no hub (SMOKE) is session_not_found and reads no store', () => {
    const toggle = buildTagToggle({
      hub: () => null,
      pastSessions: () => {
        throw new Error('the Past store was read')
      },
      tags: () => {
        throw new Error('the tags store was read')
      }
    })

    expect(toggle.live({ id: 's1', tagId: 'g', on: true })).toEqual({
      ok: false,
      code: 'session_not_found'
    })
  })

  it('reads the hub at call time, so a hub made after the build is the one written', () => {
    const rig = fakeHub(['s1'])
    let hub: FakeHub | null = null
    const toggle = buildTagToggle({
      hub: () => hub,
      pastSessions: () => pastStore([]),
      tags: () => tags
    })
    hub = rig.hub

    expect(toggle.live({ id: 's1', tagId: 'g', on: true })).toEqual({ ok: true, tagIds: ['g'] })
    expect(rig.writes).toEqual([{ id: 's1', tagIds: ['g'] }])
  })
})
