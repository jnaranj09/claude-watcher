// I13 on the desktop: the Past page shows the rows the shared `pastView` returns for the same rows,
// query, filters and tag list. No mock of an internal module (only the `window.pastSessions`
// bridge is stubbed): each case sets its filters through the real rail filter UI and types the
// query into the real search box, then compares the page's rows, in the page's order, with a
// direct `pastView(...)` call for the same inputs. A page that only searched by name would show
// different rows in the cases that discriminate: tag, folder, launched and name search AND tag. The time filter is `last 30 days` against
// launch times of now and 2020, so no case sits near a day boundary. The clock is the page's own.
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
import { NO_FILTERS, type SessionFilters } from '../../../../shared/filters/sessionFilters'

const WS: Workspace[] = [{ id: 'w1', name: 'Ops', color: 'blue', defaultCwd: null }]
const TAGS: Tag[] = [
  { id: 't1', name: 'prod', color: 'rose', workspaceId: null },
  { id: 't2', name: 'web', color: 'blue', workspaceId: null }
]
const OLD = new Date(2020, 0, 1).getTime()
const row = (
  id: string,
  name: string,
  cwd: string,
  tagIds: string[],
  launchedAt: number,
  endedAt: number
): PastSession => ({ id, name, cwd, workspaceId: 'w1', tagIds, launchedAt, endedAt })
const NOW = Date.now()
const ROWS = [
  row('r1', 'billing api', '/w/api', ['t1'], NOW, NOW),
  row('r2', 'web app', '/w/web', ['t2'], OLD, OLD + 4),
  row('r3', 'Billing worker', '/w/api', [], NOW, NOW - 1),
  row('r4', 'docs', '/w/docs', ['t1', 't2'], OLD, OLD + 2)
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

function click(r: RenderResult, testId: string): void {
  const el = r.container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  expect(el).not.toBeNull()
  act(() => el?.click())
}

/** Add one filter through the rail: the `Filter` button, `Add filter`, the type, then its row. */
function addFilter(r: RenderResult, filterType: string, row: string): void {
  click(r, 'past-filter-toggle')
  click(r, 'past-filter-add')
  click(r, `past-filter-type-${filterType}`)
  click(r, `past-filter-${row}`)
}

const CASES: Array<{
  label: string
  query: string
  ui: Array<[filterType: string, row: string]>
  filters: SessionFilters
  names: string[]
}> = [
  {
    label: 'no filter',
    query: '',
    ui: [],
    filters: NO_FILTERS,
    names: ['billing api', 'web app', 'Billing worker', 'docs']
  },
  {
    label: 'name only',
    query: ' BILLING ',
    ui: [],
    filters: NO_FILTERS,
    names: ['billing api', 'Billing worker']
  },
  {
    label: 'tag',
    query: '',
    ui: [['tag', 'tag-row-t1']],
    filters: { ...NO_FILTERS, tagIds: ['t1'] },
    names: ['billing api', 'docs']
  },
  {
    label: 'folder',
    query: '',
    ui: [['folder', 'folder-row-/w/api']],
    filters: { ...NO_FILTERS, folders: ['/w/api'] },
    names: ['billing api', 'Billing worker']
  },
  {
    label: 'launched in the last 30 days',
    query: '',
    ui: [['launched', 'launched-row-30d']],
    filters: { ...NO_FILTERS, launched: { kind: 'preset', range: '30d' } },
    names: ['billing api', 'Billing worker']
  },
  {
    label: 'name search AND tag',
    query: 'billing',
    ui: [['tag', 'tag-row-t1']],
    filters: { ...NO_FILTERS, tagIds: ['t1'] },
    names: ['billing api']
  },
  {
    label: 'name search matching nothing, with a tag',
    query: 'zzz',
    ui: [['tag', 'tag-row-t2']],
    filters: { ...NO_FILTERS, tagIds: ['t2'] },
    names: []
  }
]

describe('PastSessionsPage rows equal the shared pastView (I13)', () => {
  it.each(CASES)('$label', async ({ query, ui, filters, names }) => {
    const r = renderComponent(
      <SessionsDialog page="past" onPageChange={() => {}} onClose={() => {}} />
    )
    cleanup = r.unmount
    await flush()
    // The rows loaded: every case starts from the four rows.
    expect(shownNames(r)).toHaveLength(ROWS.length)
    ui.forEach(([filterType, row]) => addFilter(r, filterType, row))
    type(searchBox(r), query)
    const expected = pastView({
      rows: ROWS,
      query,
      filters,
      visibleTagIds: new Set(TAGS.map((t) => t.id)),
      now: Date.now()
    })
    expect(expected.map((e) => e.name)).toEqual(names)
    expect(shownNames(r)).toEqual(names)
  })
})
