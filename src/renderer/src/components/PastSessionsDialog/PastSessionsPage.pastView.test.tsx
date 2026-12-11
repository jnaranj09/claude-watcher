// I13 on the desktop: the Past page's rows are what the shared `pastView` returns, so the phone and
// the desktop cannot disagree. The shared module is wrapped in a spy; its real code still runs.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, type JSX } from 'react'
import { flush, renderComponent, type RenderResult } from '../../test/renderComponent'
import { SessionsDialog } from '../SessionsDialog/SessionsDialog'
import { pastSessionsStore } from '../../stores/pastSessionsStore'
import { workspacesStore } from '../../stores/workspacesStore'
import { tagsStore } from '../../stores/tagsStore'
import { boardStore } from '../../stores/boardStore'
import type { PastSession, Tag, Workspace } from '../../../../shared/ipc/contract'
import * as shared from '../../../../shared/filters/pastFilters'

vi.mock('../../../../shared/filters/pastFilters', async (importOriginal) => {
  const actual = await importOriginal<typeof shared>()
  return { ...actual, pastView: vi.fn(actual.pastView) }
})

const WS: Workspace[] = [{ id: 'w1', name: 'Ops', color: 'blue', defaultCwd: null }]
const T1: Tag = { id: 't1', name: 'prod', color: 'rose', workspaceId: null }
const row = (id: string, name: string, tagIds: string[], endedAt: number): PastSession => ({
  id,
  name,
  cwd: `/w/${id}`,
  workspaceId: 'w1',
  tagIds,
  launchedAt: 1,
  endedAt
})
const ROWS = [row('r1', 'billing api', ['t1'], 3), row('r2', 'web app', [], 2)]

let cleanup: (() => void) | undefined

beforeEach(() => {
  ;(window as unknown as { pastSessions: unknown }).pastSessions = {
    list: vi.fn(() => Promise.resolve(ROWS))
  }
  act(() => {
    workspacesStore.setState({ workspaces: WS, activeId: 'w1', loaded: true })
    tagsStore.setState({ tags: [T1], loaded: true })
    pastSessionsStore.setState({ sessions: [], loaded: false })
    boardStore.setState({ viewMode: 'board', focusedTerminalId: null, launchedTerminals: {} })
  })
})

afterEach(() => {
  cleanup?.()
  cleanup = undefined
  act(() => {
    pastSessionsStore.setState({ sessions: [], loaded: false })
    tagsStore.setState({ tags: [], loaded: false })
    workspacesStore.setState({ workspaces: [], activeId: 'default', loaded: false })
  })
  vi.clearAllMocks()
})

function names(r: RenderResult): string[] {
  return [...r.container.querySelectorAll('[data-testid="past-session-name"]')].map(
    (e) => e.textContent ?? ''
  )
}

describe('PastSessionsPage rows come from the shared pastView (I13)', () => {
  it('lists exactly the rows pastView returns for the page inputs', async () => {
    const r = renderComponent(
      (<SessionsDialog page="past" onPageChange={() => {}} onClose={() => {}} />) as JSX.Element
    )
    cleanup = r.unmount
    await flush()
    const calls = vi.mocked(shared.pastView).mock.calls
    expect(calls.length).toBeGreaterThan(0)
    const last = calls[calls.length - 1]?.[0]
    expect(last?.query).toBe('')
    expect(last?.visibleTagIds.has('t1')).toBe(true)
    const expected = shared.pastView(last as Parameters<typeof shared.pastView>[0])
    expect(names(r)).toEqual(expected.map((e) => e.name))
    expect(names(r)).toHaveLength(2)
  })
})
