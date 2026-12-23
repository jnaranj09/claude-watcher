// The extra keys on the terminal screen (spec 2026-11-28 phone key repeat): `ExtraKeys` builds the
// chunk with the latch in it, and the screen's send uses the latch up, so a Ctrl+← does not leave
// Ctrl on for the next key.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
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
  id: 's1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status: 'YourTurn',
  column: 'needs-you',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
}

let sent: unknown[] = []

async function render(): Promise<ReactTestRenderer> {
  const client = {
    send: (frame: unknown) => sent.push(frame),
    onFrame: () => () => undefined,
    request: vi.fn(() => Promise.resolve([]))
  } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <TerminalScreen terminalId={T} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}

const inputs = (): unknown[] =>
  sent.flatMap((f) => {
    const frame = f as { type: string; data?: string }
    return frame.type === 'input' ? [frame.data] : []
  })

const pressable = (tree: ReactTestRenderer, label: string) =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)

beforeEach(() => {
  sent = []
  useNavStore.getState().setMode(T, 'terminal')
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card])
})

describe('TerminalScreen extra keys', () => {
  it('Ctrl then ← sends the Ctrl form and lets Ctrl go', async () => {
    const tree = await render()
    await act(async () => pressable(tree, 'Control').props.onPress())
    await act(async () => pressable(tree, 'Arrow left').props.onPress())
    expect(inputs()).toEqual(['\x1b[1;5D'])
    expect(pressable(tree, 'Control').props.accessibilityState.selected).toBe(false)
  })
})
