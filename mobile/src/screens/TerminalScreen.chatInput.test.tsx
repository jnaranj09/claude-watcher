// I15 / E28 on the device path (review of Task 10): the soft keyboard can belong to the terminal
// page (xterm's field in the WebView), which `Keyboard.dismiss()` does not reach. So while Chat
// shows, a key the page still sends reaches no pty, the page is told to let go of focus (`blur`)
// and its input is off; Terminal again turns input back on.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PhoneFrame, RemoteSession } from '@shared/remote/protocol'
import { pageScript } from '../terminal/bridge'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { AppState } from '../ui/testing/reactNativeStub'
import { injected } from '../ui/testing/webViewStub'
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

let sent: PhoneFrame[]
let tree: ReactTestRenderer | undefined
async function render(): Promise<ReactTestRenderer> {
  const client = {
    send: (f: PhoneFrame) => {
      sent.push(f)
      return true
    },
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
  const t = tree as ReactTestRenderer
  await page(t, { type: 'ready', cols: 80, rows: 24 })
  return t
}
async function page(t: ReactTestRenderer, message: object): Promise<void> {
  const webView = t.root.find((n) => String(n.type) === 'WebView')
  await act(async () => {
    ;(webView.props.onMessage as (e: { nativeEvent: { data: string } }) => void)({
      nativeEvent: { data: JSON.stringify(message) }
    })
  })
}
async function switchTo(t: ReactTestRenderer, label: 'Chat' | 'Terminal'): Promise<void> {
  const seg: ReactTestInstance = t.root.find(
    (n) =>
      String(n.type) === 'Pressable' &&
      n.props.accessibilityRole === 'radio' &&
      n.props.accessibilityLabel === label
  )
  await act(async () => (seg.props.onPress as () => void)())
}
const inputs = (): PhoneFrame[] => sent.filter((f) => f.type === 'input')

beforeEach(() => {
  sent = []
  injected.length = 0
  AppState.emit('active')
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card])
  useNavStore.setState({ route: { name: 'terminal', terminalId: T }, modes: { [T]: 'terminal' } })
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

describe('while Chat shows, the terminal takes no keys', () => {
  it('a key the page sends in Terminal mode reaches the pty', async () => {
    const t = await render()
    await page(t, { type: 'data', data: 'a' })
    expect(inputs()).toEqual([{ type: 'input', terminalId: T, data: 'a' }])
  })

  it('a key the page still sends while Chat shows sends no input frame', async () => {
    const t = await render()
    await switchTo(t, 'Chat')
    await page(t, { type: 'data', data: 'a' })
    expect(inputs()).toEqual([])
  })

  it('switching to Chat blurs the page and turns its input off; Terminal turns it on again', async () => {
    const t = await render()
    injected.length = 0
    await switchTo(t, 'Chat')
    expect(injected).toContain(pageScript({ type: 'blur' }))
    expect(injected).toContain(pageScript({ type: 'enabled', value: false }))
    injected.length = 0
    await switchTo(t, 'Terminal')
    expect(injected).toEqual([pageScript({ type: 'enabled', value: true })])
  })
})
