// The Past chat's Back goes to the Past list, so it says so: `Back to Past sessions`, built on
// the existing `Past sessions` word.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Client } from '../connection/client'
import { WORDS } from '../copy'
import { ClientProvider } from '../screens/ClientContext'
import { useNavStore } from '../screens/navStore'
import { PastChatScreen } from './PastChatScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

describe('Past chat Back', () => {
  it('is named Back to Past sessions and opens the Past list', async () => {
    const request = vi.fn(() => new Promise(() => undefined))
    const client = { request, retry: vi.fn(), send: vi.fn(), onFrame: () => () => undefined }
    await act(async () => {
      tree = create(
        <ClientProvider value={client as unknown as Client}>
          <PastChatScreen id="0f170000-0000-4000-8000-0000000000f2" title="a" endedAt={1} />
        </ClientProvider>
      )
    })
    expect(WORDS.backToPastSessions).toBe('Back to Past sessions')
    const back = (tree as ReactTestRenderer).root.find(
      (n) =>
        String(n.type) === 'Pressable' && n.props.accessibilityLabel === WORDS.backToPastSessions
    )
    act(() => {
      back.props.onPress()
    })
    expect(useNavStore.getState().route).toEqual({ name: 'past' })
  })
})
