// An exited terminal in Chat mode (spec 2026-12-16 "Phone"): the `New session` panel stands in place
// of the message box, and a finger reaches it.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MainFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { useBoardStore } from './boardStore'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { TerminalScreen } from './TerminalScreen'
import { useChatStore } from '../chat/chatStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: false })
}))
vi.mock('../connection/files', () => ({ uploadFile: vi.fn() }))

const T = 't1'
const card = (over: Partial<RemoteSession>): RemoteSession => ({
  id: '0f170000-0000-4000-8000-0000000000a1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T,
  ...over
})

let emit: (f: MainFrame) => void
const mounted: ReactTestRenderer[] = []
function client(): Client {
  const listeners = new Set<(f: MainFrame) => void>()
  emit = (f) => listeners.forEach((l) => l(f))
  return {
    send: () => true,
    onFrame: (l: (f: MainFrame) => void) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    request: vi.fn(() =>
      Promise.resolve({ sessionId: card({}).id, items: [], earlier: null, gap: false })
    )
  } as unknown as Client
}

async function mount(element: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<ClientProvider value={client()}>{element}</ClientProvider>)
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}

const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
/** The `New session` controls a finger reaches. */
const newSession = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root
    .findAll(
      (n) =>
        String(n.type) === 'Pressable' &&
        (n.props.accessibilityLabel === 'New session' || textIn(n) === 'New session')
    )
    .filter((n) => {
      for (let at: ReactTestInstance | null = n; at !== null; at = at.parent) {
        if (at.props.pointerEvents === 'none') return false
      }
      return true
    })

beforeEach(() => {
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useNavStore.setState({ route: { name: 'terminal', terminalId: T } })
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
  useChatStore.getState().close(`live:${T}`)
})

it('terminal.exit shows the exit panel (New session), reachable in Chat', async () => {
  useBoardStore.getState().applySnapshot([card({ status: 'Working', column: 'working' })])
  useNavStore.getState().setMode(T, 'chat')
  const tree = await mount(<TerminalScreen terminalId={T} />)
  expect(newSession(tree)).toEqual([])
  await act(async () => emit({ type: 'terminal.exit', terminalId: T, exitCode: 0 }))
  expect(newSession(tree).length).toBeGreaterThan(0)
})
