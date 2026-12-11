// Invariants I3-I7 of phone tags (spec 2026-12-10 "Invariants"): the one tag write in main
// (`toggleLiveTag`, `togglePastTag`). I3 one synchronous read-then-write, I4 only a tag turned ON
// is checked, I5 a refused turn-on writes nothing, I6 a refused Past write leaves the record as it
// was, I7 a no-op writes nothing. The live board is a fake hub over a map; the Past side is the
// REAL store over a counting blob. LOCKED (`docs/agent/invariants.lock`): a builder never edits
// this file; changing an invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { createPastSessionsStore, type PastSessionsBlobStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import type { SessionHub } from '../hub/sessionHub'
import type { Tag } from '../../shared/schemas/tag'
import type { PastSession } from '../../shared/schemas/pastSession'
import type { Session } from '../../shared/schemas/session'
import { toggleLiveTag, togglePastTag } from './tagToggle'

const WS = 'wsA'
const OTHER_WS = 'wsB'

/** `g` global, `a` in the session's workspace, `b` in another one, `t` global. */
const CATALOG: Tag[] = [
  { id: 'g', name: 'global', color: 'red', workspaceId: null },
  { id: 'a', name: 'own', color: 'teal', workspaceId: WS },
  { id: 'b', name: 'elsewhere', color: 'amber', workspaceId: OTHER_WS },
  { id: 't', name: 'turned on', color: 'slate', workspaceId: null }
]

const tags: Pick<TagsStore, 'get'> = {
  get: (id) => CATALOG.find((t) => t.id === id) ?? null
}

interface FakeHub {
  hub: Pick<SessionHub, 'sessionOf' | 'setTagsLaunched'>
  board: Map<string, { tagIds: string[]; workspaceId: string }>
  writes: Array<{ id: string; tagIds: string[] }>
}

function fakeHub(
  seed: Record<string, string[]>,
  onRead: (board: FakeHub['board'], id: string) => void = () => undefined
): FakeHub {
  const board = new Map(
    Object.entries(seed).map(([id, tagIds]) => [id, { tagIds: [...tagIds], workspaceId: WS }])
  )
  const writes: FakeHub['writes'] = []
  const hub: FakeHub['hub'] = {
    sessionOf: (id): Session | undefined => {
      onRead(board, id)
      const card = board.get(id)
      return card === undefined
        ? undefined
        : launchedSession(id, { workspaceId: card.workspaceId, tagIds: [...card.tagIds] })
    },
    setTagsLaunched: (id, tagIds) => {
      writes.push({ id, tagIds: [...tagIds] })
      const card = board.get(id)
      if (card !== undefined) card.tagIds = [...tagIds]
    }
  }
  return { hub, board, writes }
}

const RECORD: PastSession = {
  id: 'p1',
  name: 'billing api',
  cwd: '/home/op/work/api',
  workspaceId: WS,
  tagIds: [],
  launchedAt: 100,
  endedAt: 200
}

/** The REAL Past store over a blob that counts writes and can be told to refuse them. */
function pastRig(record: Partial<PastSession> = {}): {
  store: ReturnType<typeof createPastSessionsStore>
  writes: () => number
  refuse: () => void
} {
  let writes = 0
  let refusing = false
  const blobStore: PastSessionsBlobStore = {
    read: () => undefined,
    write: () => {
      if (refusing) throw new Error('disk full')
      writes++
    },
    backup: () => undefined
  }
  const store = createPastSessionsStore({ blobStore, log: () => undefined })
  store.archive({ ...RECORD, ...record })
  return {
    store,
    writes: () => writes,
    refuse: () => {
      refusing = true
    }
  }
}

describe('toggleLiveTag', () => {
  it('I3: the store holds the new set before the function returns', () => {
    const rig = fakeHub({ s1: [] })
    const result = toggleLiveTag({ hub: rig.hub, tags }, { id: 's1', tagId: 'g', on: true })
    expect(result).toEqual({ ok: true, tagIds: ['g'] })
    expect(rig.board.get('s1')?.tagIds).toEqual(['g'])
  })

  it('I3: a rule write inside the read is kept', () => {
    let ruled = false
    const rig = fakeHub({ s1: [] }, (board, id) => {
      const card = board.get(id)
      if (ruled || card === undefined) return
      ruled = true
      card.tagIds = [...card.tagIds, 'R']
    })
    const result = toggleLiveTag({ hub: rig.hub, tags }, { id: 's1', tagId: 't', on: true })
    expect(rig.writes).toEqual([{ id: 's1', tagIds: ['R', 't'] }])
    expect(result).toEqual({ ok: true, tagIds: ['R', 't'] })
  })

  it('I4: a dead id held stays when another tag turns on', () => {
    const rig = fakeHub({ s1: ['dead'] })
    const result = toggleLiveTag({ hub: rig.hub, tags }, { id: 's1', tagId: 'g', on: true })
    expect(result).toEqual({ ok: true, tagIds: ['dead', 'g'] })
    expect(rig.board.get('s1')?.tagIds).toEqual(['dead', 'g'])
  })

  it.each([
    ['an unknown id', 'dead'],
    ['an out-of-scope id', 'b']
  ])('I4: turning off %s succeeds', (_label, tagId) => {
    const rig = fakeHub({ s1: ['g', tagId] })
    const result = toggleLiveTag({ hub: rig.hub, tags }, { id: 's1', tagId, on: false })
    expect(result).toEqual({ ok: true, tagIds: ['g'] })
    expect(rig.board.get('s1')?.tagIds).toEqual(['g'])
  })

  it.each([
    ['tag_not_found', 'nope'],
    ['tag_out_of_scope', 'b']
  ])('I5: turning on a tag answers %s and writes nothing', (code, tagId) => {
    const rig = fakeHub({ s1: ['g'] })
    const result = toggleLiveTag({ hub: rig.hub, tags }, { id: 's1', tagId, on: true })
    expect(result).toEqual({ ok: false, code })
    expect(rig.writes).toHaveLength(0)
    expect(rig.board.get('s1')?.tagIds).toEqual(['g'])
  })

  it('session_not_found when no live session has the id', () => {
    const rig = fakeHub({})
    const result = toggleLiveTag({ hub: rig.hub, tags }, { id: 'gone', tagId: 'g', on: true })
    expect(result).toEqual({ ok: false, code: 'session_not_found' })
    expect(rig.writes).toHaveLength(0)
  })

  it.each([
    ['turning on a tag it holds', 'g', true],
    ['turning off a tag it does not hold', 'a', false]
  ])('I7: a no-op writes nothing (%s)', (_label, tagId, on) => {
    const rig = fakeHub({ s1: ['g'] })
    const result = toggleLiveTag({ hub: rig.hub, tags }, { id: 's1', tagId, on })
    expect(result).toEqual({ ok: true, tagIds: ['g'] })
    expect(rig.writes).toHaveLength(0)
  })
})

describe('togglePastTag', () => {
  it('I3: the store holds the new set before the function returns', () => {
    const rig = pastRig()
    const before = rig.writes()
    const result = togglePastTag(
      { pastSessions: rig.store, tags },
      { id: 'p1', tagId: 'a', on: true }
    )
    expect(result).toEqual({ ok: true, tagIds: ['a'] })
    expect(rig.store.get('p1')?.tagIds).toEqual(['a'])
    expect(rig.writes()).toBe(before + 1)
  })

  it('I4: a dead id held stays when another tag turns on', () => {
    const rig = pastRig({ tagIds: ['dead'] })
    const result = togglePastTag(
      { pastSessions: rig.store, tags },
      { id: 'p1', tagId: 'g', on: true }
    )
    expect(result).toEqual({ ok: true, tagIds: ['dead', 'g'] })
    expect(rig.store.get('p1')?.tagIds).toEqual(['dead', 'g'])
  })

  it.each([
    ['an unknown id', 'dead'],
    ['an out-of-scope id', 'b']
  ])('I4: turning off %s succeeds', (_label, tagId) => {
    const rig = pastRig({ tagIds: ['g', tagId] })
    const result = togglePastTag({ pastSessions: rig.store, tags }, { id: 'p1', tagId, on: false })
    expect(result).toEqual({ ok: true, tagIds: ['g'] })
    expect(rig.store.get('p1')?.tagIds).toEqual(['g'])
  })

  it.each([
    ['tag_not_found', 'nope'],
    ['tag_out_of_scope', 'b']
  ])('I5: turning on a tag answers %s and writes nothing', (code, tagId) => {
    const rig = pastRig({ tagIds: ['g'] })
    const before = rig.writes()
    const result = togglePastTag({ pastSessions: rig.store, tags }, { id: 'p1', tagId, on: true })
    expect(result).toEqual({ ok: false, code })
    expect(rig.writes()).toBe(before)
    expect(rig.store.get('p1')?.tagIds).toEqual(['g'])
  })

  it('session_not_found when no record has the id', () => {
    const rig = pastRig()
    const before = rig.writes()
    const result = togglePastTag(
      { pastSessions: rig.store, tags },
      { id: 'gone', tagId: 'g', on: true }
    )
    expect(result).toEqual({ ok: false, code: 'session_not_found' })
    expect(rig.writes()).toBe(before)
  })

  it('already_open when the record is live again', () => {
    const rig = pastRig()
    rig.store.markLive({ ...RECORD, live: true })
    const before = rig.writes()
    const result = togglePastTag(
      { pastSessions: rig.store, tags },
      { id: 'p1', tagId: 'g', on: true }
    )
    expect(result).toEqual({ ok: false, code: 'already_open' })
    expect(rig.writes()).toBe(before)
    expect(rig.store.get('p1')?.tagIds).toEqual([])
  })

  it('I6: a refusing disk answers store_write_failed and leaves the record unchanged', () => {
    const rig = pastRig({ tagIds: ['g'] })
    rig.refuse()
    const result = togglePastTag(
      { pastSessions: rig.store, tags },
      { id: 'p1', tagId: 'a', on: true }
    )
    expect(result).toEqual({ ok: false, code: 'store_write_failed' })
    expect(rig.store.get('p1')?.tagIds).toEqual(['g'])
  })

  it.each([
    ['turning on a tag it holds', 'g', true],
    ['turning off a tag it does not hold', 'a', false]
  ])('I7: a no-op writes nothing (%s)', (_label, tagId, on) => {
    const rig = pastRig({ tagIds: ['g'] })
    const before = rig.writes()
    const result = togglePastTag({ pastSessions: rig.store, tags }, { id: 'p1', tagId, on })
    expect(result).toEqual({ ok: true, tagIds: ['g'] })
    expect(rig.writes()).toBe(before)
  })
})
