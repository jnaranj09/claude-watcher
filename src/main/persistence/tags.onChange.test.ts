// Invariant I8 of phone tags (spec 2026-12-10 "Invariants"), the tags store half: `onChange` fires
// after `save` (create and update), `remove` and `removeByWorkspace` change the list, never for a
// read; a throwing listener is contained and the others still run. The table covers every
// function of the REAL store, so a new mutator fails here until it is classified. LOCKED
// (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is the
// owner's act.
import { describe, expect, it, vi } from 'vitest'
import { createTagsStore, type TagsStore } from './tags'

/** A fresh store holding one tag, `t-new`, in workspace `wsA` (later creates get `t-2`, …). */
function storeWithTag(log: (message: string) => void = () => undefined): TagsStore {
  const ids = ['t-new', 't-2', 't-3']
  const store = createTagsStore({ log, newId: () => ids.shift() ?? 't-x' })
  store.save({ name: 'billing', color: 'red', workspaceId: 'wsA' })
  return store
}

interface Row {
  fn: Exclude<keyof TagsStore, 'onChange'>
  label: string
  fires: boolean
  act: (store: TagsStore) => unknown
}

const ROWS: Row[] = [
  {
    fn: 'save',
    label: 'create',
    fires: true,
    act: (s) => s.save({ name: 'second', color: 'teal', workspaceId: null })
  },
  {
    fn: 'save',
    label: 'update',
    fires: true,
    act: (s) => s.save({ id: 't-new', name: 'renamed', color: 'teal', workspaceId: 'wsA' })
  },
  { fn: 'remove', label: 'a held tag', fires: true, act: (s) => s.remove('t-new') },
  {
    fn: 'removeByWorkspace',
    label: 'a workspace with a tag',
    fires: true,
    act: (s) => s.removeByWorkspace('wsA')
  },
  { fn: 'list', label: 'read', fires: false, act: (s) => s.list() },
  { fn: 'get', label: 'read', fires: false, act: (s) => s.get('t-new') }
]

describe('TagsStore.onChange (I8)', () => {
  it.each(ROWS)('$fn ($label) fires: $fires', ({ fires, act }) => {
    const store = storeWithTag()
    const listener = vi.fn()
    store.onChange(listener)
    act(store)
    expect(listener).toHaveBeenCalledTimes(Number(fires))
  })

  it('the table classifies every function of the real store', () => {
    const keys = Object.keys(storeWithTag()).filter((k) => k !== 'onChange')
    expect(new Set(keys)).toEqual(new Set(ROWS.map((r) => r.fn)))
  })

  it('a listener runs after the write committed', () => {
    const store = storeWithTag()
    const seen: Array<string | undefined> = []
    store.onChange(() => seen.push(store.get('t-new')?.name))
    store.save({ id: 't-new', name: 'renamed', color: 'teal', workspaceId: 'wsA' })
    expect(seen).toEqual(['renamed'])
  })

  it('a throwing listener is contained: the next one runs, the write lands, a code is logged', () => {
    const log = vi.fn()
    const store = storeWithTag(log)
    log.mockClear()
    const counter = vi.fn()
    store.onChange(() => {
      throw new Error('listener bug')
    })
    store.onChange(counter)
    expect(() => store.remove('t-new')).not.toThrow()
    expect(counter).toHaveBeenCalledTimes(1)
    expect(store.get('t-new')).toBeNull()
    const lines = log.mock.calls.map((c) => String(c[0]))
    expect(lines.some((l) => l.includes('code=store_listener_threw store=tags'))).toBe(true)
  })

  it('the returned unsubscribe stops the listener', () => {
    const store = storeWithTag()
    const listener = vi.fn()
    const off = store.onChange(listener)
    off()
    store.remove('t-new')
    expect(listener).not.toHaveBeenCalled()
  })
})
