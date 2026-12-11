// Invariant I14 of phone tags (spec 2026-12-10 "Invariants"), the renderer half: a
// `past-sessions:changed` push while the Past page is open lists the history again, so a phone
// edit shows on the desktop; the newest list wins when two loads overlap; a closed page does not
// list.
import { createElement } from 'react'
import { act } from 'react'
import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flush, renderComponent, type RenderResult } from '../test/renderComponent'
import { deferred } from '../test/deferred'
import { SessionsDialog } from '../components/SessionsDialog/SessionsDialog'
import { pastSessionsStore, subscribePastSessionsChanged } from './pastSessionsStore'
import { tagsStore } from './tagsStore'
import { workspacesStore } from './workspacesStore'
import type { PastSession, Tag, Workspace } from '../../../shared/ipc/contract'

const WS: Workspace[] = [{ id: 'w1', name: 'Ops', color: 'blue', defaultCwd: null }]
const A: Tag = { id: 'a', name: 'alpha', color: 'amber', workspaceId: null }
const B: Tag = { id: 'b', name: 'beta', color: 'rose', workspaceId: null }
const REC: PastSession = {
  id: 'sa',
  name: 'billing api',
  cwd: '/home/op/api',
  workspaceId: 'w1',
  tagIds: [],
  launchedAt: 1_000,
  endedAt: 5_000
}

let r: RenderResult | undefined
let list: ReturnType<typeof vi.fn>
let listeners: Set<() => void>
let unsubscribe: () => void

beforeEach(() => {
  listeners = new Set()
  list = vi.fn(() => Promise.resolve([REC]))
  ;(window as unknown as { pastSessions: unknown }).pastSessions = {
    list,
    onChanged: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  // What the app entry (main.tsx) does once for the window's life.
  unsubscribe = subscribePastSessionsChanged()
  act(() => {
    workspacesStore.setState({ workspaces: WS, activeId: 'w1', loaded: true })
    tagsStore.setState({ tags: [A, B], loaded: true, pendingBySession: new Map() })
    pastSessionsStore.setState({ sessions: [], loaded: false })
  })
})
afterEach(() => {
  unsubscribe()
  r?.unmount()
  r = undefined
  act(() => {
    pastSessionsStore.setState({ sessions: [], loaded: false })
    tagsStore.setState({ tags: [], loaded: false, pendingBySession: new Map() })
  })
  vi.restoreAllMocks()
})

async function openPast(): Promise<void> {
  r = renderComponent(
    createElement(SessionsDialog, { page: 'past', onPageChange: () => {}, onClose: () => {} })
  )
  await flush()
}

async function push(): Promise<void> {
  await act(async () => {
    for (const listener of listeners) listener()
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })
}

const chips = (): HTMLElement[] =>
  within(screen.getByTestId('past-session-tags-sa')).queryAllByTestId('tag-chip')

describe('pastSessionsStore — the change push (I14)', () => {
  it('a push while the page is open lists again and draws the new tag', async () => {
    await openPast()
    expect(screen.queryByTestId('past-session-tags-sa')).not.toBeInTheDocument()
    list.mockResolvedValue([{ ...REC, tagIds: ['a'] }])
    await push()
    expect(list).toHaveBeenCalledTimes(2)
    expect(chips().map((c) => c.textContent)).toEqual(['alpha'])
  })

  it('two pushes whose first answer lands last show the second answer', async () => {
    await openPast()
    const first = deferred<PastSession[]>()
    const second = deferred<PastSession[]>()
    list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await push()
    await push()
    second.resolve([{ ...REC, tagIds: ['b'] }])
    await flush()
    first.resolve([{ ...REC, tagIds: ['a'] }])
    await flush()
    expect(chips().map((c) => c.textContent)).toEqual(['beta'])
  })

  it('a push after the page closed lists nothing', async () => {
    await openPast()
    r?.unmount()
    r = undefined
    await push()
    expect(list).toHaveBeenCalledTimes(1)
  })
})
