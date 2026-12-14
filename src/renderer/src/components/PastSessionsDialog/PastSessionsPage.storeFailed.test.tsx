// Invariant I6 of phone tags (spec 2026-12-10 "Invariants"), the renderer half: a Past tag write
// the disk refused (Electron's wrapped `store_write_failed`) is the dialog's one result toast in
// the storage words, and the box goes back to what the record holds.
import { act } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flush, renderComponent, type RenderResult } from '../../test/renderComponent'
import { dialogToast } from '../../test/toasts'
import { SessionsDialog } from '../SessionsDialog/SessionsDialog'
import { pastSessionsStore } from '../../stores/pastSessionsStore'
import { tagsStore } from '../../stores/tagsStore'
import { workspacesStore } from '../../stores/workspacesStore'
import { STORE_WRITE_FAILED_COPY } from '../../../../shared/copy/storageTerms'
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

beforeEach(() => {
  ;(window as unknown as { pastSessions: unknown }).pastSessions = {
    list: vi.fn(() => Promise.resolve([REC])),
    setTag: vi.fn(() =>
      Promise.reject(
        new Error("Error invoking remote method 'past-sessions:tag': Error: store_write_failed")
      )
    ),
    onChanged: () => () => undefined
  }
  act(() => {
    workspacesStore.setState({ workspaces: WS, activeId: 'w1', loaded: true })
    tagsStore.setState({ tags: [A], loaded: true, pendingBySession: new Map() })
    pastSessionsStore.setState({ sessions: [], loaded: false })
  })
})
afterEach(() => {
  r?.unmount()
  r = undefined
  act(() => {
    pastSessionsStore.setState({ sessions: [], loaded: false })
    tagsStore.setState({ tags: [], loaded: false, pendingBySession: new Map() })
  })
  vi.restoreAllMocks()
})

describe('PastSessionsPage — a refused disk write (I6)', () => {
  it('the wrapped store_write_failed shows STORE_WRITE_FAILED_COPY and the box reverts', async () => {
    r = renderComponent(<SessionsDialog page="past" onPageChange={() => {}} onClose={() => {}} />)
    await flush()
    await userEvent.click(screen.getByTestId('past-session-select-sa'))
    await userEvent.click(screen.getByTestId('past-session-tags-button'))
    await flush()
    await userEvent.click(screen.getByTestId('past-session-tag-picker-row-a'))
    await flush()
    expect(dialogToast('sessions')).toMatchObject({ kind: 'error', title: STORE_WRITE_FAILED_COPY })
    expect(screen.getByTestId('past-session-tag-picker-row-a')).not.toBeChecked()
  })
})
