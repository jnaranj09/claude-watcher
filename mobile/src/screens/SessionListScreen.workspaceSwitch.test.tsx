// A workspace switch is no card motion (phone-motion D4): the new workspace's cards are just there.
// The rows are keyed by the shown workspace, so a switch mounts them again with `skipEntering`, and
// the old rows' animation is not driven (no stagger, no pop).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { animationCalls, mountLog, reset as resetReanimated } from '../ui/testing/reanimatedStub'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
import { useWorkspaceStore } from './workspaceStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const card = (id: string, workspaceId: string): RemoteSession => ({
  sessionName: id,
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId,
  tagIds: [],
  terminalId: `t-${id}`,
  id
})

const workspaces = [
  { id: 'w1', name: 'One', color: 'slate' as const, active: true },
  { id: 'w2', name: 'Two', color: 'slate' as const, active: false }
]

const trees: ReactTestRenderer[] = []

beforeEach(() => {
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().clear()
  useWorkspaceStore.setState({ workspaces, picked: 'w1' })
})
afterEach(() => {
  for (const t of trees.splice(0)) act(() => t.unmount())
  resetReanimated()
})

const config = (tree: ReactTestRenderer): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'LayoutAnimationConfig')
const keys = (tree: ReactTestRenderer): string[] =>
  tree.root
    .findAll((n) => String(n.type) === 'Animated.View' && typeof n.props.testID === 'string')
    .map((n) => String(n.props.testID))

describe('SessionListScreen: workspace switch', () => {
  it('mounts the new workspace rows with skipEntering and drives no animation', async () => {
    useBoardStore.getState().applySnapshot([card('a', 'w1'), card('b', 'w2')])
    const client = {
      request: vi.fn(() => Promise.resolve(workspaces)),
      retry: vi.fn(),
      resync: vi.fn(() => Promise.resolve())
    } as unknown as Client
    let tree: ReactTestRenderer | undefined
    await act(async () => {
      tree = create(
        <ClientProvider value={client}>
          <SessionListScreen />
        </ClientProvider>
      )
    })
    const t = tree as ReactTestRenderer
    trees.push(t)
    expect(keys(t)).toEqual(['header:working', 'a'])
    expect(config(t).props.skipEntering).toBe(false)

    const callsBefore = animationCalls.length
    mountLog.length = 0
    await act(async () => {
      useWorkspaceStore.getState().pick('w2')
    })

    expect(keys(t)).toEqual(['header:working', 'b'])
    expect(config(t).props.skipEntering).toBe(true)
    // The old rows unmounted and the new ones mounted; nothing was animated by the switch.
    expect(mountLog.filter((e) => e.key === 'a').map((e) => e.event)).toEqual(['unmount'])
    expect(mountLog.filter((e) => e.key === 'b').map((e) => e.event)).toEqual(['mount'])
    expect(animationCalls.length).toBe(callsBefore)
  })
})
