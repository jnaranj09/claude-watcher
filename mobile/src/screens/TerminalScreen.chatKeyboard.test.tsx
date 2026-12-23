// The keyboard in Chat (spec 2026-12-22 "Phone", R8): only the Chat layer makes room for it. The
// screen's own room is off in Chat, and stays off after a switch to Terminal until the Chat keyboard
// is gone, so the terminal (and the desktop pty) never shrinks for it.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PhoneFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { AppState, showKeyboard } from '../ui/testing/reactNativeStub'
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
  status: 'WaitingForInput',
  column: 'idle',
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
  const webView = (tree as ReactTestRenderer).root.find((n) => String(n.type) === 'WebView')
  await act(async () => {
    ;(webView.props.onMessage as (e: { nativeEvent: { data: string } }) => void)({
      nativeEvent: { data: JSON.stringify({ type: 'ready', cols: 80, rows: 24 }) }
    })
  })
  return tree as ReactTestRenderer
}
/** The screen's own `KeyboardAvoidingView`: the outermost one. */
const outer = (t: ReactTestRenderer): ReactTestInstance =>
  t.root.findAll((n) => String(n.type) === 'KeyboardAvoidingView')[0] as ReactTestInstance
const switchTo = (t: ReactTestRenderer, label: 'Chat' | 'Terminal'): Promise<void> =>
  act(async () => {
    const seg = t.root.find(
      (n) =>
        String(n.type) === 'Pressable' &&
        n.props.accessibilityRole === 'radio' &&
        n.props.accessibilityLabel === label
    )
    ;(seg.props.onPress as () => void)()
  })
const keyboard = (open: boolean): Promise<void> => act(async () => showKeyboard(open))
const fields = (t: ReactTestRenderer): ReactTestInstance[] =>
  t.root.findAll((n) => String(n.type) === 'TextInput')

beforeEach(() => {
  sent = []
  injected.length = 0
  AppState.emit('active')
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card])
  useNavStore.setState({ route: { name: 'terminal', terminalId: T }, modes: {} })
})
afterEach(async () => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
  await keyboard(false)
})

describe('the keyboard in Chat', () => {
  it('a new terminal opens in Chat, with the message box', async () => {
    const t = await render()
    expect(fields(t)).toHaveLength(1)
    expect(outer(t).props.enabled).toBe(false)
  })

  it('opening and closing it sends no frame and tells the terminal page nothing', async () => {
    const t = await render()
    sent.length = 0
    injected.length = 0
    await keyboard(true)
    await keyboard(false)
    expect(sent).toEqual([])
    expect(injected).toEqual([])
    expect(outer(t).props.enabled).toBe(false)
  })

  it('switching to Terminal with it open keeps the screen room off until it is gone', async () => {
    const t = await render()
    await keyboard(true)
    await switchTo(t, 'Terminal')
    expect(outer(t).props.enabled).toBe(false)
    await keyboard(false)
    expect(outer(t).props.enabled).toBe(true)
  })

  it('Terminal mode keeps its own room for the keyboard', async () => {
    const t = await render()
    await switchTo(t, 'Terminal')
    await keyboard(true)
    expect(outer(t).props.enabled).toBe(true)
    expect(t.root.findAll((n) => String(n.type) === 'KeyboardAvoidingView')).toHaveLength(1)
  })
})
