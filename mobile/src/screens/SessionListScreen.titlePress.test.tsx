// The workspace name in the session list's top bar opens the workspace switcher, like its icon.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const card = (over: Partial<RemoteSession> & { id: string }): RemoteSession => ({
  sessionName: over.id,
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w2',
  tagIds: [],
  terminalId: `t-${over.id}`,
  ...over
})

describe('SessionListScreen title', () => {
  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useBoardStore.getState().applySnapshot([card({ id: 'there' })])
  })

  it('opens the workspace sheet from a tap on the workspace name', async () => {
    const workspaces = [
      { id: 'w1', name: 'Personal', color: 'slate', active: true },
      { id: 'w2', name: 'Ops', color: 'slate', active: false }
    ]
    const client = {
      request: vi.fn(() => Promise.resolve(workspaces)),
      retry: vi.fn()
    } as unknown as Client
    let tree: ReactTestRenderer | undefined
    await act(async () => {
      tree = create(
        <ClientProvider value={client}>
          <SessionListScreen />
        </ClientProvider>
      )
    })
    const root = (tree as ReactTestRenderer).root
    const title = root.find(
      (n) => String(n.type) === 'Pressable' && n.props.testID === 'top-bar-title'
    )
    await act(async () => {
      title.props.onPress()
    })
    const rows = root
      .findAll((n) => String(n.type) === 'Pressable')
      .map((n) => n.props.accessibilityLabel)
    expect(rows).toContain('Ops, 1 session, 1 working')
  })
})
