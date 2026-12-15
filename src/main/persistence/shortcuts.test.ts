import { STORE_WRITE_FAILED } from '../../shared/schemas/storageHealth'
import { describe, it, expect, vi } from 'vitest'
import { createShortcutsStore, SHORTCUT_ERROR, type ShortcutsBlobStore } from './shortcuts'
import type { ShortcutsFile } from '../../shared/schemas/shortcut'
import type { Template } from '../../shared/schemas/template'

function fakeBlobStore(initial?: unknown): ShortcutsBlobStore & {
  written: ShortcutsFile[]
  backups: number
} {
  const written: ShortcutsFile[] = []
  let backups = 0
  return {
    written,
    get backups() {
      return backups
    },
    read: () => initial,
    write: (value: ShortcutsFile) => void written.push(value),
    backup: () => void backups++
  }
}

const A = {
  name: 'approve',
  alias: 'ap',
  text: 'I explicitly approve',
  workspaceId: null,
  params: []
}
const B = { name: 'go on', alias: 'go', text: 'continue', workspaceId: null, params: [] }

function idSeq(): () => string {
  let n = 0
  return () => `sc-${++n}`
}

describe('createShortcutsStore', () => {
  it('starts empty when there is no file', () => {
    expect(createShortcutsStore({ newId: idSeq() }).list()).toEqual([])
  })

  it('create mints an id and returns the saved row plus the list', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    const result = store.save(A)
    expect(result.saved).toEqual({ id: 'sc-1', ...A, favorite: false })
    expect(result.shortcuts).toEqual([{ id: 'sc-1', ...A, favorite: false }])
    expect(store.get('sc-1')).toEqual({ id: 'sc-1', ...A, favorite: false })
  })

  it('update keeps the id', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    store.save(A)
    const result = store.save({ id: 'sc-1', ...A, text: 'approved' })
    expect(result.saved.id).toBe('sc-1')
    expect(result.shortcuts).toHaveLength(1)
    expect(result.saved.text).toBe('approved')
  })

  it('throws not_found when updating an unknown id', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    expect(() => store.save({ id: 'nope', ...A })).toThrow(SHORTCUT_ERROR.notFound)
  })

  it('throws alias_taken when another row already holds the alias', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    store.save(A)
    expect(() => store.save(B)).not.toThrow()
    expect(() => store.save({ ...B, alias: 'ap' })).toThrow(SHORTCUT_ERROR.aliasTaken)
  })

  it('an update keeping its OWN alias is not a collision', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    store.save(A)
    expect(() => store.save({ id: 'sc-1', ...A, text: 'changed' })).not.toThrow()
  })

  it('allows two shortcuts to share a name (uniqueness is on the alias only)', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    store.save(A)
    expect(() => store.save({ ...B, name: A.name })).not.toThrow()
  })

  it('lists sorted by alias', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    store.save({ ...A, alias: 'zz' })
    store.save({ ...B, alias: 'aa' })
    expect(store.list().map((s) => s.alias)).toEqual(['aa', 'zz'])
  })

  it('remove is idempotent for an unknown id', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    store.save(A)
    expect(store.remove('nope')).toHaveLength(1)
    expect(store.remove('sc-1')).toEqual([])
  })

  it('hydrates from a healthy file', () => {
    const file = { version: 3, shortcuts: [{ id: 'sc-9', ...A }] }
    const store = createShortcutsStore({ blobStore: fakeBlobStore(file), newId: idSeq() })
    expect(store.get('sc-9')).toEqual({ id: 'sc-9', ...A, favorite: false })
  })

  it('loads a v2 file through the migration and persists it as v3', () => {
    const blob = fakeBlobStore({
      version: 2,
      shortcuts: [
        {
          id: 'old-1',
          name: 'approve',
          keys: ['Ctrl+Alt+O', 'Ctrl+Alt+A'],
          text: 'I explicitly approve',
          workspaceId: null
        }
      ]
    })
    const store = createShortcutsStore({ blobStore: blob, newId: idSeq() })
    expect(store.list()).toEqual([
      {
        id: 'old-1',
        name: 'approve',
        alias: 'oa',
        text: 'I explicitly approve',
        workspaceId: null,
        favorite: false,
        params: []
      }
    ])
    expect(blob.written[0]?.version).toBe(3)
    expect(blob.backups).toBe(0)
  })

  it('backs up + resets to empty on a corrupt file, logging a CODE only', () => {
    const log = vi.fn()
    const blob = fakeBlobStore({ version: 2, shortcuts: [{ id: 'x', keys: ['nope'] }] })
    const store = createShortcutsStore({ blobStore: blob, log, newId: idSeq() })
    expect(store.list()).toEqual([])
    expect(blob.backups).toBe(1)
    expect(log).toHaveBeenCalledWith(
      '[claude-watcher][shortcuts] code=shortcuts_corrupt_reset_to_defaults'
    )
  })

  it('UX-06: a failed write undoes the save, throws store_write_failed, and logs a code', () => {
    const log = vi.fn()
    const blob: ShortcutsBlobStore = {
      read: () => undefined,
      write: () => {
        throw new Error('disk full')
      },
      backup: () => {}
    }
    const store = createShortcutsStore({ blobStore: blob, log, newId: idSeq() })
    expect(() => store.save(A)).toThrow(STORE_WRITE_FAILED)
    expect(store.list()).toEqual([])
    expect(log).toHaveBeenCalledWith('[claude-watcher][shortcuts] code=shortcuts_write_failed')
  })

  // Workspaces (Task 6) — the cascade calls this AFTER a delete is already committed. Global
  // rows (workspaceId: null) must survive untouched.
  it('removeByWorkspace deletes only that workspace rows and returns the count', () => {
    const blob = fakeBlobStore()
    const store = createShortcutsStore({ blobStore: blob, newId: idSeq() })
    store.save({ name: 'glob', alias: 'gl', text: 'global', workspaceId: null, params: [] })
    store.save({ name: 'one', alias: 'on', text: 'one', workspaceId: 'w1', params: [] })
    store.save({ name: 'two', alias: 'tw', text: 'two', workspaceId: 'w2', params: [] })
    const before = blob.written.length
    expect(store.removeByWorkspace('w1')).toBe(1)
    expect(store.list().map((s) => s.name)).toEqual(['glob', 'two'])
    // Fix round 1, Finding 2 — a removal that is never PERSISTED comes back on the next boot,
    // resurrected under a workspace that no longer exists. Deleting the persist() call inside
    // removeByWorkspace must turn this red.
    expect(blob.written.length).toBe(before + 1)
    expect(blob.written.at(-1)).toEqual({ version: 3, shortcuts: store.list() })
  })

  it('NEVER logs a shortcut value (name or text) on any path', () => {
    const log = vi.fn()
    const blob = fakeBlobStore({
      version: 2,
      shortcuts: [{ id: 'x', name: 'SECRETNAME', text: 'SECRETTEXT' }]
    })
    createShortcutsStore({ blobStore: blob, log, newId: idSeq() })
    expect(log).toHaveBeenCalled()
    for (const call of log.mock.calls) {
      const line = String(call[0])
      expect(line).not.toContain('SECRETNAME')
      expect(line).not.toContain('SECRETTEXT')
    }
  })
})

describe('createShortcutsStore — favorites', () => {
  it('setFavorite pins and unpins a row and persists it', () => {
    const blob = fakeBlobStore()
    const store = createShortcutsStore({ blobStore: blob, newId: idSeq() })
    const { saved } = store.save(A)
    expect(store.setFavorite(saved.id, true)[0]?.favorite).toBe(true)
    expect(blob.written.at(-1)?.shortcuts[0]?.favorite).toBe(true)
    expect(store.setFavorite(saved.id, false)[0]?.favorite).toBe(false)
  })
  it('setFavorite on an unknown id throws shortcut_not_found', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    expect(() => store.setFavorite('nope', true)).toThrow(SHORTCUT_ERROR.notFound)
  })
  it('save keeps favorite', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    const { saved } = store.save(A)
    store.setFavorite(saved.id, true)
    expect(store.save({ ...A, id: saved.id, text: 'changed' }).saved.favorite).toBe(true)
  })
  it('a new row is not a favorite', () => {
    const store = createShortcutsStore({ newId: idSeq() })
    expect(store.save(A).saved.favorite).toBe(false)
  })
  it('a refused write undoes the pin and throws store_write_failed', () => {
    const blob: ShortcutsBlobStore = {
      read: () => ({ version: 3, shortcuts: [{ id: 'sc-1', ...A, favorite: false }] }),
      write: () => {
        throw new Error('disk full')
      },
      backup: () => {}
    }
    const store = createShortcutsStore({ blobStore: blob, log: vi.fn(), newId: idSeq() })
    expect(() => store.setFavorite('sc-1', true)).toThrow(STORE_WRITE_FAILED)
    expect(store.get('sc-1')?.favorite).toBe(false)
  })
})

describe('createShortcutsStore — templates that link a shortcut (F8)', () => {
  const RULE = { label: 'a', pattern: null, maxLength: 200 }
  const FIT = { name: 'p', alias: 'p', text: 'do $1', workspaceId: null, params: [RULE] }
  const used = (workspaceId: string | null = null): Template =>
    ({ id: 't1', workspaceId, promptShortcutId: 'sc-1' }) as Template
  function make(users: Template[] = [used()]): {
    store: ReturnType<typeof createShortcutsStore>
    blob: ReturnType<typeof fakeBlobStore>
  } {
    const blob = fakeBlobStore()
    const store = createShortcutsStore({
      blobStore: blob,
      log: vi.fn(),
      newId: idSeq(),
      templatesUsing: (id) => (id === 'sc-1' ? users : [])
    })
    store.save(FIT)
    return { store, blob }
  }

  it('delete while a template uses it is shortcut_in_use', () => {
    const { store } = make()
    expect(() => store.remove('sc-1')).toThrowError(new Error(SHORTCUT_ERROR.inUse))
    expect(store.get('sc-1')).not.toBeNull()
  })

  it('delete with no template using it works', () => {
    const { store } = make([])
    store.remove('sc-1')
    expect(store.get('sc-1')).toBeNull()
  })

  it.each([
    ['adds $*', { text: 'do $*', params: [] }],
    ['changes the rule count', { params: [RULE, RULE] }],
    ['starts with a dash', { text: '-do $1' }],
    ['moves to another workspace', { workspaceId: 'w2' }]
  ])('a save that %s is shortcut_in_use and the row is unchanged', (_l, over) => {
    const { store } = make()
    expect(() => store.save({ ...FIT, id: 'sc-1', ...over })).toThrowError(
      new Error(SHORTCUT_ERROR.inUse)
    )
    expect(store.get('sc-1')?.text).toBe('do $1')
    expect(store.get('sc-1')?.workspaceId).toBeNull()
    expect(store.get('sc-1')?.params).toEqual([RULE])
  })

  it('a text edit that keeps it fitting saves, and params round-trip', () => {
    const { store } = make()
    const rules = [{ label: 'b', pattern: '^x$', maxLength: 5 }]
    const { saved } = store.save({ ...FIT, id: 'sc-1', text: 'redo $1', params: rules })
    expect(saved.text).toBe('redo $1')
    expect(store.get('sc-1')?.params).toEqual(rules)
  })

  it('a create never asks templatesUsing', () => {
    const using = vi.fn(() => [used()])
    const store = createShortcutsStore({ log: vi.fn(), templatesUsing: using })
    store.save({ ...FIT, text: '-x $1' })
    expect(using).not.toHaveBeenCalled()
  })

  it('removeByWorkspace removes a used shortcut with no check', () => {
    const store = createShortcutsStore({ log: vi.fn(), templatesUsing: () => [used('w1')] })
    store.save({ ...FIT, workspaceId: 'w1' })
    expect(store.removeByWorkspace('w1')).toBe(1)
  })
})
