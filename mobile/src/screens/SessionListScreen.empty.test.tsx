// The session list's empty body (phone-motion D3): while connected and empty the scroll content
// grows (`flexGrow: 1`) so `EmptyState`'s `flex: 1` box has room to centre; not connected, the same box.
import { StyleSheet } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { EmptyState } from '../ui/EmptyState'
import { space } from '../ui/tokens'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(): Promise<ReactTestRenderer> {
  const client = {
    request: vi.fn(() => Promise.resolve([])),
    retry: vi.fn(),
    resync: vi.fn(() => Promise.resolve()),
    onFrame: vi.fn(() => () => undefined)
  } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <SessionListScreen />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}

const box = (tree: ReactTestRenderer): Record<string, unknown> => {
  const state = tree.root.findByType(EmptyState)
  const view = state.find((n) => n.props.entering !== undefined)
  return StyleSheet.flatten(view.props.style) as Record<string, unknown>
}

describe('SessionListScreen empty body', () => {
  beforeEach(() => {
    useBoardStore.getState().applySnapshot([])
  })

  it('connected and empty: the content grows and EmptyState is a centred flex box', async () => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    const tree = await render()
    const scroll = tree.root.find((n) => n.props.contentContainerStyle !== undefined)
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).flexGrow).toBe(1)
    expect(box(tree)).toMatchObject({
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: space.xxxl
    })
  })

  it('connected with sessions: the content does not grow', async () => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useBoardStore.getState().applySnapshot([
      {
        id: 'a',
        sessionName: 'a',
        projectPath: '/p',
        status: 'Working',
        column: 'working',
        enteredColumnAt: 1,
        pid: 1,
        workspaceId: 'w',
        tagIds: [],
        terminalId: 't-a'
      }
    ])
    const tree = await render()
    const scroll = tree.root.find((n) => n.props.contentContainerStyle !== undefined)
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle)).not.toHaveProperty('flexGrow')
  })

  it('not connected: the same box', async () => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'noAnswer' })
    expect(box(await render())).toMatchObject({
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: space.xxxl
    })
  })

  it('EmptyState has an entering prop', async () => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'noAnswer' })
    const tree = await render()
    expect(
      tree.root.findByType(EmptyState).find((n) => n.props.entering !== undefined)
    ).toBeDefined()
  })
})
