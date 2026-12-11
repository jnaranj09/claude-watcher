// I13 on the desktop: the Past page shows the rows the shared `pastView` returns for the same
// rows, query, filters, tag list and clock, so the phone and the desktop cannot disagree. No mock:
// the page is rendered with real rows and its DOM is compared with a direct `pastView` call.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { flush, renderComponent, type RenderResult } from '../../test/renderComponent'
import { SessionsDialog } from '../SessionsDialog/SessionsDialog'
import { pastSessionsStore } from '../../stores/pastSessionsStore'
import { workspacesStore } from '../../stores/workspacesStore'
import { tagsStore } from '../../stores/tagsStore'
import { boardStore } from '../../stores/boardStore'
import type { PastSession, Tag, Workspace } from '../../../../shared/ipc/contract'
import { pastView } from '../../../../shared/filters/pastFilters'
import { NO_FILTERS } from '../../../../shared/filters/sessionFilters'

const WS: Workspace[] = [{ id: 'w1', name: 'Ops', color: 'blue', defaultCwd: null }]
const TAGS: Tag[] = [
  { id: 't1', name: 'prod', color: 'rose', workspaceId: null },
  { id: 't2', name: 'web', color: 'blue', workspaceId: null }
]
const row = (
  id: string,
  name: string,
  cwd: string,
  tagIds: string[],
  endedAt: number
): PastSession => ({ id, name, cwd, workspaceId: 'w1', tagIds, launchedAt: 1, endedAt })
const ROWS = [
  row('r1', 'billing api', '/w/api', ['t1'], 5),
  row('r2', 'web app', '/w/web', ['t2'], 4),
  row('r3', 'Billing worker', '/w/api', [], 3),
  row('r4', 'docs', '/w/docs', ['t1', 't2'], 2)
]

let cleanup: (() => void) | undefined

beforeEach(() => {
  ;(window as unknown as { pastSessions: unknown }).pastSessions = {
    list: vi.fn(() => Promise.resolve(ROWS))
  }
  act(() => {
    workspacesStore.setState({ workspaces: WS, activeId: 'w1', loaded: true })
    tagsStore.setState({ tags: TAGS, loaded: true })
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
})

function type(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const searchBox = (r: RenderResult): HTMLInputElement =>
  r.container.querySelector('[data-testid="past-session-search"]') as HTMLInputElement

const shownNames = (r: RenderResult): string[] =>
  [...r.container.querySelectorAll('[data-testid="past-session-name"]')].map(
    (e) => e.textContent ?? ''
  )

describe('PastSessionsPage rows equal the shared pastView (I13)', () => {
  it.each(['', ' BILLING ', 'web', 'zzz'])('query %j', async (query) => {
    const r = renderComponent(
      <SessionsDialog page="past" onPageChange={() => {}} onClose={() => {}} />
    )
    cleanup = r.unmount
    await flush()
    type(searchBox(r), query)
    const expected = pastView({
      rows: ROWS,
      query,
      filters: NO_FILTERS,
      visibleTagIds: new Set(TAGS.map((t) => t.id)),
      now: Date.now()
    })
    expect(shownNames(r).sort()).toEqual(expected.map((e) => e.name).sort())
  })
})
