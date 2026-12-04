// The session list's top bar opens Past sessions (spec 2026-12-01-phone-past-sessions "Phone").
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { useNavStore } from './navStore'
import { SessionListScreen } from './SessionListScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('SessionListScreen Past sessions action', () => {
  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useBoardStore.getState().applySnapshot([])
    useNavStore.setState({ route: { name: 'list' } })
  })

  it('the top bar action named Past sessions goes to the past route', async () => {
    const client = {
      request: vi.fn(() => Promise.resolve([])),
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
    const action = (tree as ReactTestRenderer).root.find(
      (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === WORDS.pastSessions
    )
    await act(async () => {
      action.props.onPress()
    })
    expect(useNavStore.getState().route).toEqual({ name: 'past' })
  })
})
