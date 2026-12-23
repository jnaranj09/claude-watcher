// E28 (spec 2026-12-16 "Phone" One screen, two views): switching to Chat first closes the keyboard,
// so the compose box lets go before the Chat layer covers it; switching back to Terminal does not.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { dismissCalls } from '../ui/testing/reactNativeStub'
import { useBoardStore } from './boardStore'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { TerminalScreen } from './TerminalScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: false })
}))
vi.mock('../connection/files', () => ({ uploadFile: vi.fn() }))

const T = 't1'
const card: RemoteSession = {
  id: '0f170000-0000-4000-8000-0000000000a1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
}

let tree: ReactTestRenderer | undefined
async function render(): Promise<ReactTestRenderer> {
  const client = {
    send: () => true,
    onFrame: () => () => undefined,
    request: vi.fn(() =>
      Promise.resolve({ sessionId: card.id, items: [], earlier: null, gap: false })
    )
  } as unknown as Client
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <TerminalScreen terminalId={T} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}
const segment = (t: ReactTestRenderer, label: string): ReactTestInstance =>
  t.root.find(
    (n) =>
      String(n.type) === 'Pressable' &&
      n.props.accessibilityRole === 'radio' &&
      n.props.accessibilityLabel === label
  )
async function press(t: ReactTestRenderer, label: string): Promise<void> {
  await act(async () => {
    ;(segment(t, label).props.onPress as () => void)()
  })
}

beforeEach(() => {
  dismissCalls.count = 0
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card])
  useNavStore.setState({ route: { name: 'terminal', terminalId: T }, modes: { [T]: 'terminal' } })
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

describe('E28: switching to Chat closes the keyboard', () => {
  it('Chat dismisses the keyboard once and sets the mode', async () => {
    const t = await render()
    await press(t, 'Chat')
    expect(dismissCalls.count).toBe(1)
    expect(useNavStore.getState().modeFor(T)).toBe('chat')
  })

  it('back to Terminal leaves the keyboard alone', async () => {
    const t = await render()
    await press(t, 'Chat')
    await press(t, 'Terminal')
    expect(dismissCalls.count).toBe(1)
    expect(useNavStore.getState().modeFor(T)).toBe('terminal')
  })
})
