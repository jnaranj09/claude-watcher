// Past sessions uses the session list's pull (phone-motion D2b): no `RefreshControl`, the first
// load shows the indicator (`busy`), an armed release runs one `past.list`, the indicator springs
// back when the load settles (answer or failure), and a workspace change mid-pull ends the pull.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { panOf, reset as resetGestures } from '../ui/testing/gestureHandlerStub'
import { reset as resetHaptics } from '../ui/testing/hapticsStub'
import { finishAnimations, reset as resetReanimated } from '../ui/testing/reanimatedStub'
import { reset as resetWorklets } from '../ui/testing/workletsStub'
import { PullScroll } from '../ui/PullScroll'
import { motion } from '../ui/tokens'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { PastSessionsScreen } from './PastSessionsScreen'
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

type Answer = { resolve(v: unknown): void; reject(e: Error): void; workspaceId: unknown }
let pending: Answer[]
let request: ReturnType<typeof vi.fn>
let mounted: ReactTestRenderer[] = []

/** Every `past.list` waits for the test to answer it. */
async function render(): Promise<ReactTestRenderer> {
  request = vi.fn((_command: string, input?: { body?: { workspaceId?: unknown } }) => {
    return new Promise((resolve, reject) => {
      pending.push({ resolve, reject, workspaceId: input?.body?.workspaceId })
    })
  })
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

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

const answer = async (i: number, sessions: RemotePastSession[]): Promise<void> => {
  await act(async () => {
    pending[i]?.resolve({ sessions })
  })
}

async function pull(tree: ReactTestRenderer): Promise<void> {
  const pan = panOf(tree)
  await act(async () => {
    pan.drag(80)
  })
  await act(async () => {
    pan.release()
  })
}

const settle = (): Promise<void> =>
  act(async () => {
    finishAnimations()
  })

/** A refresh shows `Refreshing` for at least `motion.refreshMin`: step the fake clock past it. */
const waitRefreshMin = (): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(motion.refreshMin)
  })

// A tree left mounted would reload on the next test's store reset and answer into `pending`.
afterEach(() => {
  vi.useRealTimers()
  for (const tree of mounted) act(() => tree.unmount())
  mounted = []
})

beforeEach(() => {
  pending = []
  resetGestures()
  resetHaptics()
  resetReanimated()
  resetWorklets()
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useWorkspaceStore.setState({
    workspaces: [
      { id: 'w', name: 'Personal', color: 'slate', active: true },
      { id: 'w2', name: 'Ops', color: 'slate', active: false }
    ],
    picked: null
  })
  useNavStore.setState({ route: { name: 'past' } })
})

describe('PastSessionsScreen pull', () => {
  it('renders no RefreshControl', async () => {
    const tree = await render()
    expect(tree.root.findAll((n) => String(n.type) === 'RefreshControl')).toHaveLength(0)
    expect(tree.root.findAll((n) => n.props.refreshControl !== undefined)).toHaveLength(0)
  })

  it('the first load shows the indicator in Refreshing until past.list answers', async () => {
    const tree = await render()
    expect(texts(tree)).toContain('Refreshing')
    await answer(0, [past('a')])
    await settle()
    expect(texts(tree)).not.toContain('Refreshing')
  })

  it('a pull past pullArm and release runs one past.list; the indicator goes when it answers', async () => {
    vi.useFakeTimers()
    const tree = await render()
    await answer(0, [past('a')])
    await settle()
    await pull(tree)
    expect(request).toHaveBeenCalledTimes(2)
    expect(texts(tree)).toContain('Refreshing')
    await answer(1, [past('a'), past('b')])
    await waitRefreshMin()
    await settle()
    expect(texts(tree)).not.toContain('Refreshing')
  })

  it('a failed pull shows pastLoadFailed with Try again, and the indicator goes', async () => {
    vi.useFakeTimers()
    const tree = await render()
    await answer(0, [past('a')])
    await settle()
    await pull(tree)
    await act(async () => {
      pending[1]?.reject(new Error('boom'))
    })
    await waitRefreshMin()
    await settle()
    expect(texts(tree)).toContain(WORDS.pastLoadFailed)
    expect(texts(tree)).toContain(WORDS.tryAgain)
    expect(texts(tree)).not.toContain('Refreshing')
  })

  it('a workspace change mid-pull ends the pull, then the new workspace shows its first load', async () => {
    vi.useFakeTimers()
    const tree = await render()
    await answer(0, [past('a')])
    await settle()
    await pull(tree)
    expect(texts(tree)).toContain('Refreshing')
    await act(async () => {
      useWorkspaceStore.setState({ picked: 'w2' })
    })
    // The old workspace's pull is over; the indicator now stands for w2's first load (busy).
    expect(pending[2]?.workspaceId).toBe('w2')
    // The stale answer for w changes nothing.
    await answer(1, [past('stale')])
    expect(texts(tree)).not.toContain('stale')
    expect(texts(tree)).toContain('Refreshing')
    await answer(2, [past('ops')])
    await waitRefreshMin()
    await settle()
    expect(texts(tree)).not.toContain('Refreshing')
    expect(texts(tree)).toContain('ops')
  })

  /** Starts a pull through PullScroll's own `onRefresh` prop and reports whether its promise settled. */
  async function startPull(tree: ReactTestRenderer): Promise<{ settled: () => boolean }> {
    let settled = false
    await act(async () => {
      const onRefresh = tree.root.findByType(PullScroll).props.onRefresh as () => Promise<void>
      void onRefresh().then(() => {
        settled = true
      })
    })
    return { settled: () => settled }
  }

  it('a workspace change settles the pending pull even while the new workspace has not answered', async () => {
    const tree = await render()
    await answer(0, [past('a')])
    const p = await startPull(tree)
    expect(p.settled()).toBe(false)
    await act(async () => {
      useWorkspaceStore.setState({ picked: 'w2' })
    })
    expect(pending[2]?.workspaceId).toBe('w2')
    expect(p.settled()).toBe(true)
  })

  it('unmounting mid-pull settles the promise', async () => {
    const tree = await render()
    await answer(0, [past('a')])
    const p = await startPull(tree)
    expect(p.settled()).toBe(false)
    await act(async () => {
      tree.unmount()
    })
    expect(p.settled()).toBe(true)
  })

  it('a disconnect mid-pull settles the promise', async () => {
    const tree = await render()
    await answer(0, [past('a')])
    const p = await startPull(tree)
    expect(p.settled()).toBe(false)
    await act(async () => {
      useConnectionStore.setState({ state: 'noAnswer' })
    })
    expect(p.settled()).toBe(true)
  })

  it('a pull with an empty list is possible and the content grows to centre the empty state', async () => {
    const tree = await render()
    await answer(0, [])
    await settle()
    const scroll = tree.root.find(
      (n) => String(n.type) === 'Animated.ScrollView' || n.props.contentContainerStyle !== undefined
    )
    expect(scroll.props.contentContainerStyle).toMatchObject({ flexGrow: 1 })
    await pull(tree)
    expect(request).toHaveBeenCalledTimes(2)
  })
})
