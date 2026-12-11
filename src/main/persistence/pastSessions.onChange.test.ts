// Invariants I7 and I8 of phone tags (spec 2026-12-10 "Invariants"): the Past sessions store's
// `onChange` fires exactly when the listed records change (`archive`, `setTags` on a listed record,
// `remove`, `removeByWorkspace`, `markLive` over a listed record), never for a no-op `setTags`, a
// live or missing `markLive`, `dropLive`, `setMemory` or a read; a throwing listener is contained
// and the others still run. The table covers every function of the REAL store, so a new mutator
// fails here until it is classified. LOCKED (`docs/agent/invariants.lock`): a builder never edits
// this file; changing an invariant is the owner's act.
import { describe, expect, it, vi } from 'vitest'
import { createPastSessionsStore, type PastSessionsStore } from './pastSessions'
import type { PastSession } from '../../shared/schemas/pastSession'

const RECORD: PastSession = {
  id: 'p1',
  name: 'billing api',
  cwd: '/home/op/work/api',
  workspaceId: 'default',
  tagIds: ['t1'],
  launchedAt: 100,
  endedAt: 200
}

type State = 'listed' | 'live' | 'missing'

/** A fresh store holding `p1` as `state`. */
function storeWith(
  state: State,
  log: (message: string) => void = () => undefined
): PastSessionsStore {
  const store = createPastSessionsStore({ log })
  const seed: Record<State, () => void> = {
    listed: () => void store.archive(RECORD),
    live: () => store.markLive({ ...RECORD, live: true }),
    missing: () => undefined
  }
  seed[state]()
  return store
}

interface Row {
  fn: Exclude<keyof PastSessionsStore, 'onChange'>
  state: State
  fires: boolean
  act: (store: PastSessionsStore) => unknown
}

const ROWS: Row[] = [
  {
    fn: 'markLive',
    state: 'listed',
    fires: true,
    act: (s) => s.markLive({ ...RECORD, live: true })
  },
  {
    fn: 'markLive',
    state: 'live',
    fires: false,
    act: (s) => s.markLive({ ...RECORD, live: true })
  },
  {
    fn: 'markLive',
    state: 'missing',
    fires: false,
    act: (s) => s.markLive({ ...RECORD, live: true })
  },
  { fn: 'setTags', state: 'listed', fires: true, act: (s) => s.setTags('p1', ['t1', 't2']) },
  // I7: the same set again is no change.
  { fn: 'setTags', state: 'listed', fires: false, act: (s) => s.setTags('p1', ['t1']) },
  { fn: 'archive', state: 'missing', fires: true, act: (s) => s.archive(RECORD) },
  { fn: 'remove', state: 'listed', fires: true, act: (s) => s.remove('p1') },
  {
    fn: 'removeByWorkspace',
    state: 'listed',
    fires: true,
    act: (s) => s.removeByWorkspace('default')
  },
  { fn: 'dropLive', state: 'live', fires: false, act: (s) => s.dropLive('p1') },
  {
    fn: 'setMemory',
    state: 'listed',
    fires: false,
    act: (s) =>
      s.setMemory('p1', {
        state: 'saved',
        specifics: 1,
        facts: 0,
        tasks: 0,
        episodes: 0,
        episodeId: null
      })
  },
  { fn: 'list', state: 'listed', fires: false, act: (s) => s.list() },
  { fn: 'get', state: 'listed', fires: false, act: (s) => s.get('p1') }
]

describe('PastSessionsStore.onChange (I8, I7)', () => {
  it.each(ROWS)('$fn on a $state record fires: $fires', ({ state, fires, act }) => {
    const store = storeWith(state)
    const listener = vi.fn()
    store.onChange(listener)
    act(store)
    expect(listener).toHaveBeenCalledTimes(Number(fires))
  })

  it('setTags on a live record throws not_found and fires nothing', () => {
    const store = storeWith('live')
    const listener = vi.fn()
    store.onChange(listener)
    expect(() => store.setTags('p1', ['t2'])).toThrow('not_found')
    expect(listener).not.toHaveBeenCalled()
  })

  it('the table classifies every function of the real store', () => {
    const keys = Object.keys(storeWith('missing')).filter((k) => k !== 'onChange')
    expect(new Set(keys)).toEqual(new Set(ROWS.map((r) => r.fn)))
  })

  it('a listener runs after the write committed', () => {
    const store = storeWith('listed')
    const seen: string[][] = []
    store.onChange(() => seen.push(store.get('p1')?.tagIds ?? []))
    store.setTags('p1', ['t1', 't2'])
    expect(seen).toEqual([['t1', 't2']])
  })

  it('a throwing listener is contained: the next one runs, the write lands, a code is logged', () => {
    const log = vi.fn()
    const store = storeWith('listed', log)
    log.mockClear()
    const counter = vi.fn()
    store.onChange(() => {
      throw new Error('listener bug')
    })
    store.onChange(counter)
    expect(() => store.setTags('p1', ['t1', 't2'])).not.toThrow()
    expect(counter).toHaveBeenCalledTimes(1)
    expect(store.get('p1')?.tagIds).toEqual(['t1', 't2'])
    const lines = log.mock.calls.map((c) => String(c[0]))
    expect(lines.some((l) => l.includes('code=store_listener_threw store=past_sessions'))).toBe(
      true
    )
  })

  it('the returned unsubscribe stops the listener', () => {
    const store = storeWith('listed')
    const listener = vi.fn()
    const off = store.onChange(listener)
    off()
    store.setTags('p1', ['t1', 't2'])
    expect(listener).not.toHaveBeenCalled()
  })
})
