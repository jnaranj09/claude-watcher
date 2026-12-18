// Rule P (final review): Attach stays in the top bar in both modes, but its progress and failure
// line draw in the compose box under the Chat layer, so a pick that lands while Chat shows switches
// to Terminal.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PhoneFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { AppState } from '../ui/testing/reactNativeStub'
import { injected } from '../ui/testing/webViewStub'
import { useBoardStore } from './boardStore'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { AttachSheet } from './AttachSheet'
import type { PickedFile } from './composeModel'
import { TerminalScreen } from './TerminalScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: false })
}))
const uploadFile = vi.hoisted(() => vi.fn(() => Promise.resolve({ ok: true as const })))
vi.mock('../connection/files', () => ({ uploadFile }))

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
beforeEach(() => {
  uploadFile.mockClear()
  sent = []
  injected.length = 0
  AppState.emit('active')
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card])
  useNavStore.setState({ route: { name: 'terminal', terminalId: T }, modes: {} })
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

describe('an attach pick while Chat shows', () => {
  it('switches to Terminal and starts the upload', async () => {
    const t = await render()
    await switchTo(t, 'Chat')
    expect(useNavStore.getState().modeFor(T)).toBe('chat')
    const sheet = t.root.find((n) => n.type === AttachSheet)
    await act(async () => {
      ;(sheet.props.onPick as (f: PickedFile[]) => void)([
        { uri: 'file:///c/a.png', name: 'a.png', size: 3 }
      ])
    })
    expect(useNavStore.getState().modeFor(T)).toBe('terminal')
    expect(uploadFile).toHaveBeenCalledTimes(1)
  })

  it('in Terminal mode a pick leaves the mode alone', async () => {
    const t = await render()
    const sheet = t.root.find((n) => n.type === AttachSheet)
    await act(async () => {
      ;(sheet.props.onPick as (f: PickedFile[]) => void)([
        { uri: 'file:///c/b.png', name: 'b.png', size: 3 }
      ])
    })
    expect(useNavStore.getState().modeFor(T)).toBe('terminal')
    expect(uploadFile).toHaveBeenCalledTimes(1)
  })
})
