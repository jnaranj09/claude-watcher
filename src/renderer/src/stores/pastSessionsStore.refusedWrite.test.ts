// A refused Past tag write still leaves the open Past page current (I14 with a refusal): the write
// drops any list read still in flight (latest wins) and answers no list, so it reads again. A
// phone edit pushed just before the refused write shows instead of stale rows.
import { createElement } from 'react'
import { act } from 'react'
import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flush, renderComponent, type RenderResult } from '../test/renderComponent'
import { deferred } from '../test/deferred'
import { SessionsDialog } from '../components/SessionsDialog/SessionsDialog'
import {
  pastSessionsStore,
  setPastSessionTag,
  subscribePastSessionsChanged
} from './pastSessionsStore'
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
    setTag: vi.fn(() =>
      Promise.reject(
        new Error("Error invoking remote method 'past-sessions:tag': Error: store_write_failed")
      )
    ),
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

describe('pastSessionsStore — a refused tag write', () => {
  it('a push read in flight when the write is refused still ends in fresh rows', async () => {
    r = renderComponent(
      createElement(SessionsDialog, { page: 'past', onPageChange: () => {}, onClose: () => {} })
    )
    await flush()
    // A phone edit pushes: its read goes out and is still in flight.
    const pushed = deferred<PastSession[]>()
    list.mockReturnValueOnce(pushed.promise).mockResolvedValue([{ ...REC, tagIds: ['a'] }])
    act(() => {
      for (const listener of listeners) listener()
    })
    // The operator's write is refused before that read lands.
    await act(async () => {
      await expect(setPastSessionTag('sa', 'b', true)).rejects.toThrow('store_write_failed')
    })
    pushed.resolve([{ ...REC, tagIds: ['a'] }])
    await flush()
    const chips = within(screen.getByTestId('past-session-tags-sa')).getAllByTestId('tag-chip')
    expect(chips.map((c) => c.textContent)).toEqual(['alpha'])
  })
})
