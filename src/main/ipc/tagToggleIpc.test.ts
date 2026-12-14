// Invariants I19 (main part) and I6 (IPC part) of phone tags (spec 2026-12-10 "Invariants"): the
// desktop IPC handlers parse `TagToggleSchema` once (a whole-set body or an extra key is refused and
// writes nothing) and throw each refusal as its exact code; `handlePastSessionTag` answers the
// list after the write, so the renderer hydrates from it. LOCKED (`docs/agent/invariants.lock`): a
// builder never edits this file; changing an invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { createPastSessionsStore, type PastSessionsBlobStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import type { SessionHub } from '../hub/sessionHub'
import type { PastSession } from '../../shared/schemas/pastSession'
import type { Tag } from '../../shared/schemas/tag'
import { handlePastSessionTag, handleSessionTag } from './tagToggleIpc'

const WS = 'wsA'
const CATALOG: Tag[] = [
  { id: 'g', name: 'global', color: 'red', workspaceId: null },
  { id: 'a', name: 'own', color: 'teal', workspaceId: WS },
  { id: 'b', name: 'elsewhere', color: 'amber', workspaceId: 'wsB' }
]
const tags: Pick<TagsStore, 'get'> = { get: (id) => CATALOG.find((t) => t.id === id) ?? null }

/** A live board of one session, `s1` in `wsA` holding `held`, that counts its writes. */
function liveHub(held: string[] = []): {
  hub: Pick<SessionHub, 'sessionOf' | 'setTagsLaunched'>
  writes: () => number
} {
  let tagIds = [...held]
  let writes = 0
  return {
    hub: {
      sessionOf: (id) =>
        id === 's1' ? launchedSession('s1', { workspaceId: WS, tagIds: [...tagIds] }) : undefined,
      setTagsLaunched: (_id, next) => {
        writes++
        tagIds = [...next]
      }
    },
    writes: () => writes
  }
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

/** The REAL Past store holding `p1`, over a blob that can be told to refuse writes. */
function pastStore(): { store: ReturnType<typeof createPastSessionsStore>; refuse: () => void } {
  let refusing = false
  const blobStore: PastSessionsBlobStore = {
    read: () => undefined,
    write: () => {
      if (refusing) throw new Error('disk full')
    },
    backup: () => undefined
  }
  const store = createPastSessionsStore({ blobStore, log: () => undefined })
  store.archive(RECORD)
  return {
    store,
    refuse: () => {
      refusing = true
    }
  }
}

/** What `run` throws (undefined when it returns): a refusal must be an `Error` whose message is
 *  exactly its code. */
function thrown(run: () => unknown): unknown {
  try {
    run()
  } catch (err) {
    return err
  }
  return undefined
}

describe('handleSessionTag (I19)', () => {
  it('answers the session tags after the write', () => {
    const live = liveHub(['a'])
    expect(handleSessionTag({ id: 's1', tagId: 'g', on: true }, { hub: live.hub, tags })).toEqual({
      tagIds: ['a', 'g']
    })
    expect(live.writes()).toBe(1)
  })

  it.each([
    ['session_not_found', { id: 'gone', tagId: 'g', on: true }],
    ['tag_not_found', { id: 's1', tagId: 'nope', on: true }],
    ['tag_out_of_scope', { id: 's1', tagId: 'b', on: true }]
  ])('a refusal throws exactly %s and writes nothing', (code, raw) => {
    const live = liveHub()
    const err = thrown(() => handleSessionTag(raw, { hub: live.hub, tags }))
    expect(err).toBeInstanceOf(Error)
    expect(err).toHaveProperty('message', code)
    expect(live.writes()).toBe(0)
  })

  it('with no hub yet it throws exactly session_not_found', () => {
    const err = thrown(() =>
      handleSessionTag({ id: 's1', tagId: 'g', on: true }, { hub: null, tags })
    )
    expect(err).toBeInstanceOf(Error)
    expect(err).toHaveProperty('message', 'session_not_found')
  })

  it.each([
    ['a whole-set body', { id: 's1', tagIds: ['g'] }],
    ['an extra key', { id: 's1', tagId: 'g', on: true, tagIds: ['g'] }],
    ['a missing direction', { id: 's1', tagId: 'g' }]
  ])('%s is refused and writes nothing', (_label, raw) => {
    const live = liveHub()
    expect(() => handleSessionTag(raw, { hub: live.hub, tags })).toThrow()
    expect(live.writes()).toBe(0)
  })
})

describe('handlePastSessionTag (I19, I6)', () => {
  it('answers the store list after the write', () => {
    const past = pastStore()
    const answer = handlePastSessionTag(
      { id: 'p1', tagId: 'a', on: true },
      { pastSessions: past.store, tags }
    )
    expect(answer).toEqual(past.store.list())
    expect(answer.find((r) => r.id === 'p1')?.tagIds).toEqual(['a'])
  })

  it('a live record throws exactly already_open', () => {
    const past = pastStore()
    past.store.markLive({ ...RECORD, live: true })
    const err = thrown(() =>
      handlePastSessionTag({ id: 'p1', tagId: 'a', on: true }, { pastSessions: past.store, tags })
    )
    expect(err).toBeInstanceOf(Error)
    expect(err).toHaveProperty('message', 'already_open')
  })

  it('a refusing disk throws exactly store_write_failed and keeps the record', () => {
    const past = pastStore()
    past.refuse()
    const err = thrown(() =>
      handlePastSessionTag({ id: 'p1', tagId: 'a', on: true }, { pastSessions: past.store, tags })
    )
    expect(err).toBeInstanceOf(Error)
    expect(err).toHaveProperty('message', 'store_write_failed')
    expect(past.store.get('p1')?.tagIds).toEqual([])
  })

  it('a whole-set body is refused and writes nothing', () => {
    const past = pastStore()
    expect(() =>
      handlePastSessionTag({ id: 'p1', tagIds: ['a'] }, { pastSessions: past.store, tags })
    ).toThrow()
    expect(past.store.get('p1')?.tagIds).toEqual([])
  })
})
