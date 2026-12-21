// Invariant I20 of the phone Chat view (spec 2026-12-16 "Invariants", "Phone" One screen two views;
// D19, D45, E11): switching modes keeps the terminal attached. (a) Terminal → Chat → Terminal sends
// no `view` frame after the first (no re-view, no `view` null), and `TerminalView` stays mounted;
// (b) structural: in Chat mode the Chat layer is an absolutely positioned layer that does not hold
// the terminal, and no ancestor of `TerminalView` changes `display`, `height`, `width` or `flex`
// between the modes (the rendered tree's props compared). The device half of I20 (the desktop
// pty's cols and rows do not change) is the Task 12 device check.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PhoneFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { AppState } from '../ui/testing/reactNativeStub'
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
const mounted: ReactTestRenderer[] = []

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
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <TerminalScreen terminalId={T} />
      </ClientProvider>
    )
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}

const webViews = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === 'WebView')
async function pageReady(tree: ReactTestRenderer): Promise<void> {
  const webView = webViews(tree)[0] as ReactTestInstance
  await act(async () => {
    ;(webView.props.onMessage as (e: { nativeEvent: { data: string } }) => void)({
      nativeEvent: { data: JSON.stringify({ type: 'ready', cols: 80, rows: 24 }) }
    })
  })
}
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
async function switchTo(tree: ReactTestRenderer, label: 'Chat' | 'Terminal'): Promise<void> {
  const seg = tree.root.find(
    (n) =>
      String(n.type) === 'Pressable' &&
      n.props.accessibilityRole === 'radio' &&
      (n.props.accessibilityLabel === label || textIn(n) === label)
  )
  await act(async () => (seg.props.onPress as () => void)())
}
const views = (): PhoneFrame[] => sent.filter((f) => f.type === 'view')

const flat = (style: unknown): Record<string, unknown> =>
  Object.assign(
    {},
    ...[style].flat(Infinity as 1).filter((s) => s !== null && typeof s === 'object')
  )
/** The layout props of every host element above the terminal's WebView, outermost last. */
function terminalAncestry(tree: ReactTestRenderer): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (let at = (webViews(tree)[0] as ReactTestInstance).parent; at !== null; at = at.parent) {
    if (typeof at.type !== 'string') continue
    const s = flat(at.props.style)
    out.push({
      type: at.type,
      display: s.display,
      height: s.height,
      width: s.width,
      flex: s.flex
    })
  }
  return out
}

beforeEach(() => {
  sent = []
  AppState.emit('active')
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card])
  useNavStore.setState({ route: { name: 'terminal', terminalId: T } })
  useNavStore.getState().setMode(T, 'terminal')
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
})

describe('I20: switching modes keeps the terminal attached', () => {
  it('(a) Terminal → Chat → Terminal sends no view frame after the first; the terminal stays mounted', async () => {
    const tree = await render()
    await pageReady(tree)
    expect(views()).toEqual([{ type: 'view', terminalId: T, cols: 80, rows: 24 }])
    await switchTo(tree, 'Chat')
    expect(webViews(tree)).toHaveLength(1)
    await switchTo(tree, 'Terminal')
    await switchTo(tree, 'Chat')
    expect(webViews(tree)).toHaveLength(1)
    expect(views()).toEqual([{ type: 'view', terminalId: T, cols: 80, rows: 24 }])
  })

  it('(b) the Chat layer is absolutely positioned, apart from the terminal; no terminal ancestor changes size', async () => {
    const tree = await render()
    await pageReady(tree)
    const inTerminal = terminalAncestry(tree)
    await switchTo(tree, 'Chat')
    const chat = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'chat-view')
    const chatChain: ReactTestInstance[] = []
    for (let at: ReactTestInstance | null = chat; at !== null; at = at.parent) chatChain.push(at)
    // The Chat layer: the nearest absolutely positioned host at or above `chat-view`.
    const layer = chatChain.find(
      (n) => typeof n.type === 'string' && flat(n.props.style).position === 'absolute'
    )
    expect(layer).toBeDefined()
    expect((layer as ReactTestInstance).findAll((n) => String(n.type) === 'WebView')).toEqual([])
    expect(terminalAncestry(tree)).toEqual(inTerminal)
  })
})
