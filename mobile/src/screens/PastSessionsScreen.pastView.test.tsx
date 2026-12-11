// I13, the phone part: `PastSessionsScreen` gets its rows from the shared `pastView` (the Task 4
// table's rows and queries, same ids as `src/shared/filters/pastFilters.test.ts`).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pastView } from '@shared/filters/pastFilters'
import { NO_FILTERS } from '@shared/filters/sessionFilters'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { PastSessionsScreen } from './PastSessionsScreen'
import { useTagsStore } from './tagsStore'
import { useWorkspaceStore } from './workspaceStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ago = (h: number): number => Date.now() - h * 3_600_000
const ROWS: RemotePastSession[] = [
  {
    id: 'r1',
    name: 'billing api',
    cwd: '/w/api',
    tagIds: ['t1'],
    launchedAt: ago(3),
    endedAt: ago(1)
  },
  {
    id: 'r2',
    name: 'web app',
    cwd: '/w/web',
    tagIds: ['t2'],
    launchedAt: ago(50),
    endedAt: ago(40)
  },
  {
    id: 'r3',
    name: 'Billing worker',
    cwd: '/w/api',
    tagIds: [],
    launchedAt: ago(90),
    endedAt: ago(60)
  },
  {
    id: 'r4',
    name: 'docs',
    cwd: '/w/docs',
    tagIds: ['t1', 't2'],
    launchedAt: ago(200),
    endedAt: ago(190)
  }
]

const mounted: ReactTestRenderer[] = []
const shown = (tree: ReactTestRenderer): string[] =>
  tree.root
    .findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityHint === WORDS.open)
    .map((n) => String(n.props.accessibilityLabel).split(',')[0] ?? '')

describe('PastSessionsScreen rows are pastView rows (I13)', () => {
  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useWorkspaceStore.setState({
      workspaces: [{ id: 'w', name: 'Personal', color: 'slate', active: true }],
      picked: null
    })
    useNavStore.setState({ route: { name: 'past' } })
    useTagsStore.getState().apply([
      { id: 't1', name: 'one', color: 'blue', workspaceId: null },
      { id: 't2', name: 'two', color: 'red', workspaceId: 'w' }
    ])
  })
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
    useTagsStore.getState().clear()
  })

  it.each([' BILLING ', 'billing', 'web', 'zzz', ''])('query %j', async (query) => {
    const request = vi.fn(() => Promise.resolve({ sessions: ROWS }))
    let tree: ReactTestRenderer | undefined
    await act(async () => {
      tree = create(
        <ClientProvider value={{ request, retry: vi.fn() } as unknown as Client}>
          <PastSessionsScreen />
        </ClientProvider>
      )
    })
    mounted.push(tree as ReactTestRenderer)
    const t = tree as ReactTestRenderer
    const search = t.root.find(
      (n) => String(n.type) === 'TextInput' && n.props.accessibilityLabel === WORDS.search
    )
    await act(async () => search.props.onChangeText(query))
    const expected = pastView({
      rows: ROWS,
      query,
      filters: NO_FILTERS,
      visibleTagIds: new Set(['t1', 't2']),
      now: Date.now()
    }).map((r) => r.name)
    expect(shown(t)).toEqual(expected)
  })
})
