// I10 (spec 2026-12-10 phone tags, M2): settled and quiet, the Past list shows the store. A
// `past.changed` in ANY state starts a new `past.list` and the older answer is dropped, whichever
// order they land in; the reload is silent (the rows stay, no pull indicator).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { PullScroll } from '../ui/PullScroll'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { PastSessionsScreen } from './PastSessionsScreen'
import { usePastStore } from './pastStore'
import { useWorkspaceStore } from './workspaceStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const past = (id: string): RemotePastSession => ({
  id,
  name: id,
  cwd: `/home/me/${id}`,
  endedAt: Date.now() - 3_600_000,
  tagIds: [],
  launchedAt: Date.now() - 7_200_000
})

interface Pending {
  resolve(rows: RemotePastSession[]): void
  reject(e: Error): void
}
let pending: Pending[]
let request: ReturnType<typeof vi.fn>
const mounted: ReactTestRenderer[] = []

async function render(): Promise<ReactTestRenderer> {
  request = vi.fn(
    () =>
      new Promise((resolve, reject) => {
        pending.push({ resolve: (sessions) => resolve({ sessions }), reject })
      })
  )
  const client = { request, retry: vi.fn() } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <PastSessionsScreen />
      </ClientProvider>
    )
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}

const answer = (i: number, rows: RemotePastSession[]): Promise<void> =>
  act(async () => pending[i]?.resolve(rows))
const bump = (): Promise<void> => act(async () => usePastStore.getState().bump())
const names = (tree: ReactTestRenderer): string[] =>
  tree.root
    .findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityHint === WORDS.open)
    .map((n) => String(n.props.accessibilityLabel).split(',')[0] ?? '')
const refreshing = (tree: ReactTestRenderer): boolean =>
  tree.root.findByType(PullScroll).props.busy === true

describe('PastSessionsScreen reloads on past.changed (I10)', () => {
  beforeEach(() => {
    pending = []
    usePastStore.setState({ changed: 0 })
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useWorkspaceStore.setState({
      workspaces: [{ id: 'w', name: 'Personal', color: 'slate', active: true }],
      picked: null
    })
    useNavStore.setState({ route: { name: 'past' } })
  })
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
  })

  it('past.changed during a load starts v2; v2 then v1 landing shows v2', async () => {
    const tree = await render()
    expect(request).toHaveBeenCalledTimes(1)
    await bump()
    expect(request).toHaveBeenCalledTimes(2)
    await answer(1, [past('v2')])
    await answer(0, [past('v1')])
    expect(names(tree)).toEqual(['v2'])
  })

  it('past.changed while Failed starts a new request', async () => {
    const tree = await render()
    await act(async () => pending[0]?.reject(new Error('x')))
    expect(
      tree.root.findAll((n) => n.props.accessibilityLabel === WORDS.tryAgain).length
    ).toBeGreaterThan(0)
    await bump()
    expect(request).toHaveBeenCalledTimes(2)
    await answer(1, [past('v2')])
    expect(names(tree)).toEqual(['v2'])
  })

  it('a reload from past.changed shows no pull indicator and keeps the rows', async () => {
    const tree = await render()
    expect(refreshing(tree)).toBe(true)
    await answer(0, [past('v1')])
    expect(refreshing(tree)).toBe(false)
    await bump()
    expect(request).toHaveBeenCalledTimes(2)
    expect(refreshing(tree)).toBe(false)
    expect(names(tree)).toEqual(['v1'])
    await answer(1, [past('v2')])
    expect(names(tree)).toEqual(['v2'])
  })
})
