// Invariant I18 of phone tags (spec 2026-12-10 "Invariants", ADR 0001 §4): the desktop sends one
// `(id, tagId, on)` call per changed tag of a click, in order, the next only after the previous
// resolved; after a refusal the rest of THAT click is not sent and every pending entry of the
// click settles; a later click is still sent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPendingTags, setSessionTags, tagsStore } from './tagsStore'
import { toastStore } from './toastStore'
import { deferred, type Deferred } from '../test/deferred'
import type { Tag } from '../../../shared/ipc/contract'

const T1: Tag = { id: 't1', name: 'one', color: 'amber', workspaceId: null }
const T2: Tag = { id: 't2', name: 'two', color: 'rose', workspaceId: null }

let calls: { args: [string, string, boolean]; d: Deferred<{ tagIds: string[] }> }[]

beforeEach(() => {
  calls = []
  const setTag = vi.fn((id: string, tagId: string, on: boolean) => {
    const d = deferred<{ tagIds: string[] }>()
    calls.push({ args: [id, tagId, on], d })
    return d.promise
  })
  ;(window as unknown as { launch: unknown }).launch = { setTag }
  tagsStore.setState({ tags: [T1, T2], loaded: true, pendingBySession: new Map() })
  toastStore.setState({ toasts: [] })
})

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

// The write chain is module state: answer every call a test left in flight.
afterEach(async () => {
  for (let i = 0; i < 4; i++) {
    for (const c of calls) c.d.resolve({ tagIds: [] })
    await settle()
  }
  vi.restoreAllMocks()
})

const sent = (): [string, string, boolean][] => calls.map((c) => c.args)
const pending = (): ReadonlyMap<string, boolean> | undefined =>
  tagsStore.getState().pendingBySession.get('s1')

describe('setSessionTags — one call per changed tag (I18)', () => {
  it('(a) call 1 refused: call 2 is never sent and no pending entry is left', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const run = setSessionTags('s1', ['t1', 't2'], () => [])
    await settle()
    expect(sent()).toEqual([['s1', 't1', true]])
    calls[0]?.d.reject(new Error('tag_not_found'))
    await run
    expect(sent()).toEqual([['s1', 't1', true]])
    expect(pending()).toBeUndefined()
    expect(applyPendingTags([], pending())).toEqual([])
  })

  it('(b) both ok: call 2 starts only after call 1 resolved', async () => {
    const run = setSessionTags('s1', ['t1', 't2'], () => [])
    await settle()
    expect(sent()).toEqual([['s1', 't1', true]])
    calls[0]?.d.resolve({ tagIds: ['t1'] })
    await settle()
    expect(sent()).toEqual([
      ['s1', 't1', true],
      ['s1', 't2', true]
    ])
    calls[1]?.d.resolve({ tagIds: ['t1', 't2'] })
    await run
    expect(pending()).toBeUndefined()
  })

  it('(c) click 1 refused, then click 2 is still sent', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = setSessionTags('s1', ['t1'], () => [])
    await settle()
    calls[0]?.d.reject(new Error('session_not_found'))
    await first
    const second = setSessionTags('s1', ['t2'], () => [])
    await settle()
    expect(sent()).toEqual([
      ['s1', 't1', true],
      ['s1', 't2', true]
    ])
    calls[1]?.d.resolve({ tagIds: ['t2'] })
    await second
  })

  it('a refused click says so once, in the Live refusal copy', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const run = setSessionTags('s1', ['t1', 't2'], () => [])
    await settle()
    calls[0]?.d.reject(
      new Error("Error invoking remote method 'session:tag': Error: session_not_found")
    )
    await run
    expect(toastStore.getState().toasts.map((t) => [t.kind, t.title])).toEqual([
      ['error', 'That session is no longer running.']
    ])
  })
})
