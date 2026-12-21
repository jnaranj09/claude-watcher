// Invariant I21 of the phone Chat view (spec 2026-12-16 "Invariants", "Phone" Status row; G6, D20,
// D44, E12, R4): the status row follows the board. Over cards Working, WaitingForInput, Connecting,
// NeedsPermission + Bash, NeedsPermission + AskUserQuestion, NeedsAttention (no tool), YourTurn and
// an unknown status, the row reads exactly what `TerminalScreen`'s subtitle reads (one helper,
// `sessionStatusLine`), never `undefined` or a trailing ` · `; the LAST card with the terminal id
// wins (the `/clear` moment); Needs you is gold with a `Terminal` button that sets the mode to
// terminal; `terminal.exit` shows the exit panel instead.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { useBoardStore } from '../screens/boardStore'
import { ClientProvider } from '../screens/ClientContext'
import { useNavStore } from '../screens/navStore'
import { sessionStatusLine } from '../screens/sessionModel'
import { TerminalScreen } from '../screens/TerminalScreen'
import { darkColors } from '../ui/tokens'
import { ChatStatusRow } from './ChatStatusRow'
import { useChatStore } from './chatStore'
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
const flat = (style: unknown): Record<string, unknown> =>
  Object.assign(
    {},
    ...[style].flat(Infinity as 1).filter((s) => s !== null && typeof s === 'object')
  )
const rowOf = (tree: ReactTestRenderer): ReactTestInstance =>
  tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'chat-status-row')
const rows = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'chat-status-row')
const terminalButton = (row: ReactTestInstance): ReactTestInstance[] =>
  row.findAll(
    (n) =>
      String(n.type) === 'Pressable' &&
      (n.props.accessibilityLabel === 'Terminal' || textIn(n) === 'Terminal')
  )
const isGold = (row: ReactTestInstance): boolean =>
  row
    .findAll((n) => String(n.type) === 'Text')
    .some((n) => flat(n.props.style).color === darkColors.needsInk)

beforeEach(() => {
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useNavStore.setState({ route: { name: 'terminal', terminalId: T } })
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
  useChatStore.getState().close(`live:${T}`)
})

const CASES: Array<[string, Partial<RemoteSession>, string, boolean]> = [
  ['Working', { status: 'Working', column: 'working' }, 'Working', false],
  ['WaitingForInput', { status: 'WaitingForInput', column: 'idle' }, 'Idle', false],
  ['Connecting', { status: 'Connecting', column: 'working' }, 'Working', false],
  [
    'NeedsPermission + Bash',
    { status: 'NeedsPermission', column: 'needs-you', pendingToolName: 'Bash' },
    'Needs you · Bash',
    true
  ],
  [
    'NeedsPermission + AskUserQuestion',
    { status: 'NeedsPermission', column: 'needs-you', pendingToolName: 'AskUserQuestion' },
    'Needs you · AskUserQuestion',
    true
  ],
  ['NeedsAttention, no tool', { status: 'NeedsAttention', column: 'needs-you' }, 'Needs you', true],
  ['YourTurn', { status: 'YourTurn', column: 'idle' }, 'Idle', false],
  ['an unknown status', { status: 'SomethingNew', column: 'idle' }, 'Idle', false]
]

describe('I21: the status row follows the board', () => {
  it.each(CASES)('%s reads exactly the subtitle text', async (_n, over, line, needsYou) => {
    const c = card(over)
    useBoardStore.getState().applySnapshot([c])
    const onTerminal = vi.fn()
    const tree = await mount(<ChatStatusRow terminalId={T} onTerminal={onTerminal} />)
    const row = rowOf(tree)
    const text = textIn(row).replace(/Terminal$/, '')
    expect(sessionStatusLine(c)).toBe(line)
    expect(text).toBe(line)
    expect(text).not.toContain('undefined')
    expect(text.endsWith(' · ')).toBe(false)
    expect(isGold(row)).toBe(needsYou)
    expect(terminalButton(row)).toHaveLength(Number(needsYou))
  })

  it("the terminal screen's subtitle reads the same helper", async () => {
    const c = card({ status: 'NeedsPermission', column: 'needs-you', pendingToolName: 'Bash' })
    useBoardStore.getState().applySnapshot([c])
    useNavStore.getState().setMode(T, 'terminal')
    const tree = await mount(<TerminalScreen terminalId={T} />)
    expect(textIn(tree.root)).toContain(sessionStatusLine(c))
  })

  it('the last card with the terminal id wins (the /clear moment)', async () => {
    useBoardStore.getState().applySnapshot([
      card({ id: '0f170000-0000-4000-8000-0000000000a1', status: 'Working', column: 'working' }),
      card({
        id: '0f170000-0000-4000-8000-0000000000a2',
        status: 'NeedsAttention',
        column: 'needs-you'
      })
    ])
    const tree = await mount(<ChatStatusRow terminalId={T} onTerminal={() => undefined} />)
    expect(textIn(rowOf(tree)).replace(/Terminal$/, '')).toBe('Needs you')
  })

  it("Needs you's Terminal button calls onTerminal once", async () => {
    useBoardStore
      .getState()
      .applySnapshot([card({ status: 'NeedsAttention', column: 'needs-you' })])
    const onTerminal = vi.fn()
    const tree = await mount(<ChatStatusRow terminalId={T} onTerminal={onTerminal} />)
    await act(async () =>
      ((terminalButton(rowOf(tree))[0] as ReactTestInstance).props.onPress as () => void)()
    )
    expect(onTerminal).toHaveBeenCalledTimes(1)
  })

  it('on the terminal screen, Terminal sets the mode to terminal', async () => {
    useBoardStore
      .getState()
      .applySnapshot([card({ status: 'NeedsAttention', column: 'needs-you' })])
    useNavStore.getState().setMode(T, 'chat')
    const tree = await mount(<TerminalScreen terminalId={T} />)
    await act(async () =>
      ((terminalButton(rowOf(tree))[0] as ReactTestInstance).props.onPress as () => void)()
    )
    expect(useNavStore.getState().modeFor(T)).toBe('terminal')
  })

  it('terminal.exit replaces the row with the exit panel (New session), reachable in Chat', async () => {
    useBoardStore.getState().applySnapshot([card({ status: 'Working', column: 'working' })])
    useNavStore.getState().setMode(T, 'chat')
    const tree = await mount(<TerminalScreen terminalId={T} />)
    expect(rows(tree)).toHaveLength(1)
    await act(async () => emit({ type: 'terminal.exit', terminalId: T, exitCode: 0 }))
    expect(rows(tree)).toEqual([])
    const reachable = tree.root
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
    expect(reachable.length).toBeGreaterThan(0)
  })
})
