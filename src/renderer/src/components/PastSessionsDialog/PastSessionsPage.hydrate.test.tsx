// Invariant I19 of phone tags (spec 2026-12-10 "Invariants"), the renderer half: the Past page
// hydrates from the list `past-sessions:tag` answers BEFORE the click's pending entry settles, so
// the box keeps the new tag right after the write resolves, and a list read still in flight from
// before the write cannot take it away when it lands.
import { act } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flush, renderComponent, type RenderResult } from '../../test/renderComponent'
import { deferred } from '../../test/deferred'
import { SessionsDialog } from '../SessionsDialog/SessionsDialog'
import { pastSessionsStore, subscribePastSessionsChanged } from '../../stores/pastSessionsStore'
import { tagsStore } from '../../stores/tagsStore'
import { workspacesStore } from '../../stores/workspacesStore'
import type { PastSession, Tag, Workspace } from '../../../../shared/ipc/contract'

const WS: Workspace[] = [{ id: 'w1', name: 'Ops', color: 'blue', defaultCwd: null }]
const A: Tag = { id: 'a', name: 'alpha', color: 'amber', workspaceId: null }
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
let setTag: ReturnType<typeof vi.fn>
let listeners: Set<() => void>
let unsubscribe: () => void

beforeEach(() => {
  listeners = new Set()
  list = vi.fn(() => Promise.resolve([REC]))
  setTag = vi.fn(() => Promise.resolve([{ ...REC, tagIds: ['a'] }]))
  ;(window as unknown as { pastSessions: unknown }).pastSessions = {
    list,
    setTag,
    onChanged: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  // What the app entry (main.tsx) does once for the window's life.
  unsubscribe = subscribePastSessionsChanged()
  act(() => {
    workspacesStore.setState({ workspaces: WS, activeId: 'w1', loaded: true })
    tagsStore.setState({ tags: [A], loaded: true, pendingBySession: new Map() })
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

const row = (): HTMLElement => screen.getByTestId('past-session-tag-picker-row-a')

describe('PastSessionsPage — the write answer hydrates the page (I19)', () => {
  it('the box keeps the new tag after the write resolves, over an older list landing late', async () => {
    r = renderComponent(<SessionsDialog page="past" onPageChange={() => {}} onClose={() => {}} />)
    await flush()
    await userEvent.click(screen.getByTestId('past-session-select-sa'))
    await userEvent.click(screen.getByTestId('past-session-tags-button'))
    await flush()
    // A list read goes out (a push) and is still in flight when the operator clicks.
    const stale = deferred<PastSession[]>()
    list.mockReturnValueOnce(stale.promise)
    act(() => {
      for (const listener of listeners) listener()
    })
    await userEvent.click(row())
    await flush()
    expect(setTag).toHaveBeenCalledWith('sa', 'a', true)
    expect(tagsStore.getState().pendingBySession.get('sa')).toBeUndefined()
    expect(row()).toBeChecked()
    stale.resolve([REC])
    await flush()
    expect(row()).toBeChecked()
    expect(screen.queryByTestId('past-session-form-no-tags')).not.toBeInTheDocument()
  })
})
