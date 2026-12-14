// The ⋮ sheet's menu rows (Rename, Mark seen, Tags, Archive, Delete) each lead with an icon, so
// their titles line up (owner 2026-12-11: the Tags row gets lucide `tag`).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
import { reset as resetReanimated } from '../ui/testing/reanimatedStub'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const card: RemoteSession = {
  id: 'one',
  sessionName: 'one',
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: 't-one'
}

const trees: ReactTestRenderer[] = []
async function render(): Promise<ReactTestRenderer> {
  const client = { request: vi.fn(), retry: vi.fn(), resync: vi.fn() } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <SessionListScreen />
      </ClientProvider>
    )
  })
  trees.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}
const row = (tree: ReactTestRenderer, label: string): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)

describe('SessionActions menu icons', () => {
  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useBoardStore.getState().applySnapshot([card])
  })
  afterEach(() => {
    for (const t of trees.splice(0)) act(() => t.unmount())
    resetReanimated()
  })

  it.each(['Rename', 'Mark seen', 'Tags', 'Archive', 'Delete'])(
    'the %s row leads with an icon',
    async (label) => {
      const tree = await render()
      await act(async () => row(tree, 'More actions: one').props.onPress())
      expect(row(tree, label).findAll((n) => String(n.type) === 'Image')).toHaveLength(1)
    }
  )
})
