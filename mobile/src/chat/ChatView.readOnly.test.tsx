// Invariant I15 of the phone Chat view (spec 2026-12-16 "Invariants", "Phone" One screen two views;
// scope, D18, D45): in F17 the Chat view sends no `input`. With the session `NeedsPermission`, in
// Chat mode, `ComposeBox`, `ExtraKeys`, Allow and Deny are not reachable (an ancestor turns pointer
// events off and hides them from TalkBack); every control of the Chat view is pressed and the fake
// client got no `input` frame.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatPage } from '@shared/remote/chat'
import type { MainFrame, PhoneFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { bindBoard } from '../screens/boardBinding'
import { ClientProvider } from '../screens/ClientContext'
import { composeFor, useComposeStore } from '../screens/composeModel'
import { useNavStore } from '../screens/navStore'
import { TerminalScreen } from '../screens/TerminalScreen'
import { bindChat } from './chatBinding'
import { useChatStore } from './chatStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const openURL = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Linking: { openURL, canOpenURL: () => Promise.resolve(true) }
}))
vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: false })
}))
vi.mock('../connection/files', () => ({ uploadFile: vi.fn() }))

const T = 't1'
const S1 = '0f170000-0000-4000-8000-0000000000a1'
const ITEM = `500:0f170000-0000-4000-8000-0000000000e1`
const card: RemoteSession = {
  id: S1,
  sessionName: 'fix-auth',
  projectPath: '/p',
  status: 'NeedsPermission',
  column: 'needs-you',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T,
  pendingToolName: 'Bash'
}
const PAGE: ChatPage = {
  sessionId: S1,
  items: [
    { kind: 'prompt', id: `100:0f170000-0000-4000-8000-0000000000e0`, text: 'run it', cut: false },
    {
      kind: 'answer',
      id: ITEM,
      blocks: [
        {
          kind: 'paragraph',
          spans: [
            { kind: 'link', href: 'https://x.example/', spans: [{ kind: 'text', text: 'docs' }] }
          ]
        },
        { kind: 'code', lang: 'sh', text: 'npm test', cut: false }
      ],
      blocksCut: false,
      raw: '[docs](https://x.example/)\n\n```sh\nnpm test\n```',
      cut: false
    },
    {
      kind: 'tools',
      id: `600:0f170000-0000-4000-8000-0000000000e2`,
      names: ['Bash'],
      more: false,
      count: 1
    }
  ],
  earlier: 'v1.x.1.y',
  gap: false
}

let sent: PhoneFrame[]
let emit: (f: MainFrame) => void
let unbind: Array<() => void>
const mounted: ReactTestRenderer[] = []

async function render(): Promise<ReactTestRenderer> {
  const listeners = new Set<(f: MainFrame) => void>()
  emit = (f) => listeners.forEach((l) => l(f))
  const client = {
    send: (f: PhoneFrame) => {
      sent.push(f)
      return true
    },
    onFrame: (l: (f: MainFrame) => void) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    request: vi.fn((command: string) =>
      Promise.resolve(command === 'chat.page' ? PAGE : { text: 'whole' })
    )
  } as unknown as Client
  unbind = [bindBoard(client), bindChat(client)]
  act(() => emit({ type: 'state.snapshot', sessions: [card] }))
  useNavStore.getState().setMode(T, 'chat')
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <TerminalScreen terminalId={T} />
      </ClientProvider>
    )
  })
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}

function ancestors(node: ReactTestInstance): ReactTestInstance[] {
  const out: ReactTestInstance[] = []
  for (let at: ReactTestInstance | null = node; at !== null; at = at.parent) out.push(at)
  return out
}
/** Pointer events off AND hidden from TalkBack, on the node or above it. */
function unreachable(node: ReactTestInstance): boolean {
  const chain = ancestors(node)
  return (
    chain.some((n) => n.props.pointerEvents === 'none') &&
    chain.some((n) => n.props.importantForAccessibility === 'no-hide-descendants')
  )
}
const pressableLabelled = (tree: ReactTestRenderer, label: string): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)

beforeEach(() => {
  sent = []
  unbind = []
  openURL.mockClear()
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useNavStore.setState({ route: { name: 'terminal', terminalId: T } })
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
  for (const off of unbind) off()
  useComposeStore.setState({ boxes: {} })
  useChatStore.getState().close(`live:${T}`)
})

describe('I15: the Chat view sends no input', () => {
  it('in Chat mode, Allow, Deny, the extra keys and the compose box are not reachable', async () => {
    composeFor(T).setText('draft') // the compose box draws its field only while it holds something
    const tree = await render()
    expect(unreachable(pressableLabelled(tree, WORDS.allowLabel))).toBe(true)
    expect(unreachable(pressableLabelled(tree, WORDS.denyLabel))).toBe(true)
    expect(unreachable(pressableLabelled(tree, 'Control'))).toBe(true)
    const inputs = tree.root.findAll((n) => String(n.type) === 'TextInput')
    expect(inputs.length).toBeGreaterThan(0)
    for (const input of inputs) expect(unreachable(input)).toBe(true)
  })

  it('every control of the Chat view is pressed and no input frame is sent', async () => {
    const tree = await render()
    const view = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'chat-view')
    const controls = view.findAll(
      (n) => typeof n.type === 'string' && typeof n.props.onPress === 'function'
    )
    expect(controls.length).toBeGreaterThan(2)
    for (const control of controls) {
      await act(async () => {
        ;(control.props.onPress as () => void)()
        await new Promise((r) => setTimeout(r, 0))
      })
    }
    // The link sheet has its own controls, and each one closes it: open it again before each.
    const press = async (control: ReactTestInstance): Promise<void> => {
      await act(async () => {
        ;(control.props.onPress as () => void)()
        await new Promise((r) => setTimeout(r, 0))
      })
    }
    const sheetControls = (): ReactTestInstance[] =>
      tree.root
        .findAll((n) => String(n.type) === 'Modal')
        .flatMap((m) =>
          m.findAll((n) => typeof n.type === 'string' && typeof n.props.onPress === 'function')
        )
    const links = view.findAll(
      (n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('chat-link-')
    )
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      await press(link)
      const count = sheetControls().length
      expect(count).toBeGreaterThan(0)
      for (let k = 0; k < count; k++) {
        if (sheetControls().length === 0) await press(link)
        const control = sheetControls()[k]
        if (control !== undefined) await press(control)
      }
    }
    expect(sent.filter((f) => f.type === 'input')).toEqual([])
  })
})
