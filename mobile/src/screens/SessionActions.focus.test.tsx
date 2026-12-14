// TalkBack focus (spec Phone, Live list): the Tags mode opening focuses the subtitle; back to the
// menu returns focus to the `Tags` row; closing the sheet moves no focus. Only the react-native
// edge is faked (`focusCalls` in the stub, `createNodeMock` for the refs).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusCalls } from '../ui/testing/reactNativeStub'
import { reset as resetReanimated } from '../ui/testing/reanimatedStub'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
import { useTagsStore } from './tagsStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const session: RemoteSession = {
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

let tree: ReactTestRenderer
const nodeOf = (id: unknown): string => (id as { testID: string }).testID
const press = (label: string): Promise<void> =>
  act(async () =>
    tree.root
      .find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
      .props.onPress()
  )

describe('Tags mode TalkBack focus', () => {
  beforeEach(async () => {
    focusCalls.length = 0
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useTagsStore.getState().apply([])
    useBoardStore.getState().applySnapshot([session])
    const client = { request: vi.fn(), retry: vi.fn(), resync: vi.fn() } as unknown as Client
    await act(async () => {
      tree = create(
        <ClientProvider value={client}>
          <SessionListScreen />
        </ClientProvider>,
        { createNodeMock: (el) => ({ testID: (el.props as { testID?: string }).testID }) }
      )
    })
  })
  afterEach(() => {
    act(() => tree.unmount())
    useTagsStore.getState().clear()
    resetReanimated()
  })

  it('opening the mode focuses the subtitle; back focuses the Tags row; Done moves nothing', async () => {
    await press('More actions: one')
    expect(focusCalls).toHaveLength(0)
    await press('Tags')
    expect(focusCalls.map(nodeOf)).toEqual(['dialog-subtitle'])
    await act(async () => tree.root.find((n) => String(n.type) === 'Modal').props.onRequestClose())
    expect(focusCalls.map(nodeOf)).toEqual(['dialog-subtitle', 'session-actions-tags'])
    await press('Tags')
    await press('Done')
    expect(focusCalls).toHaveLength(3)
  })
})
