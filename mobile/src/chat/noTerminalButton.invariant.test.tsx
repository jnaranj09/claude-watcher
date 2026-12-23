// Invariant I8 of the phone's Chat (spec docs/superpowers/specs/2026-12-23-phone-chat-composer-design.md
// "Invariants"; brief 2): the Chat layer draws no control named `Terminal`, in any of the states that
// send the operator to Terminal. Each row also asserts the words that show the state was reached.
// LOCKED once approved (docs/agent/invariants.lock): a builder never edits this file; changing an
// invariant is the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_SEND_REFUSALS, type ChatSendRefusal } from '@shared/remote/chatInput'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError, type RpcFailureCode } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { useBoardStore } from '../screens/boardStore'
import { ClientProvider } from '../screens/ClientContext'
import { useChatInputStore } from './chatInputStore'
import { chatKey, useChatStore } from './chatStore'
import { ChatLayer } from './ChatLayer'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const T = 't1'
const target = { kind: 'live', terminalId: T } as const
const KEY = chatKey(target)
const card = (status: string, column: RemoteSession['column']): RemoteSession => ({
  id: '0f170000-0000-4000-8000-0000000000a1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status,
  column,
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
})

/** The code each request of this command is refused with. */
let refusal: Partial<Record<string, RpcFailureCode>>
let requests: string[]
const client = {
  onFrame: () => () => undefined,
  request: (command: string) => {
    requests.push(command)
    const code = refusal[command]
    return code === undefined
      ? new Promise(() => undefined)
      : Promise.reject(new RpcError(code, 409))
  }
} as unknown as Client

let tree: ReactTestRenderer | undefined

const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
const named = (name: string): ReactTestInstance[] =>
  (tree as ReactTestRenderer).root.findAll(
    (n) =>
      String(n.type) === 'Pressable' && (n.props.accessibilityLabel === name || textIn(n) === name)
  )
const shown = (): string => textIn((tree as ReactTestRenderer).root)
const flush = (): Promise<void> => act(async () => new Promise<void>((r) => setTimeout(r, 0)))

async function render(): Promise<void> {
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <ChatLayer terminalId={T} target={target} exitPanel={null} />
      </ClientProvider>
    )
  })
}

const type = (text: string): void => {
  act(() => useChatInputStore.getState().setText(T, text))
}

async function send(text: string): Promise<void> {
  type(text)
  await act(async () => void useChatInputStore.getState().send(T, client))
  await flush()
}

beforeEach(() => {
  refusal = {}
  requests = []
  useChatInputStore.setState({ entries: {} })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card('WaitingForInput', 'idle')])
  useChatStore.getState().open(KEY, target, client)
  // A live conversation that loaded and has no message.
  useChatStore.setState((s) => {
    const entry = s.entries[KEY]
    if (entry === undefined) throw new Error('no chat entry')
    const loaded = { ...entry, phase: 'shown' as const, sessionId: 's1', items: [] }
    return { entries: { ...s.entries, [KEY]: loaded } }
  })
})

afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
  useChatStore.getState().close(KEY)
})

const REASONS: Record<ChatSendRefusal, string | null> = {
  session_not_live: WORDS.sessionNotRunning,
  claude_untested: 'Chat cannot send to this claude version yet. Use Terminal.',
  input_not_ready: 'Claude is not ready for a message. Check Terminal.',
  input_has_draft: 'Finish or clear the draft in Terminal.',
  input_recent: null,
  send_in_progress: null,
  send_not_confirmed: null,
  send_left_in_box: 'The message may still be in Terminal: finish or clear it there.',
  input_no_room: "Too long for the terminal's size now. Use Terminal."
}

describe('I8: the Chat layer has no Terminal control', () => {
  it('on an empty live chat', async () => {
    await render()
    expect(shown()).toContain(WORDS.chatEmptyLive)
    expect(named('Terminal').map(textIn)).toEqual([])
  })

  it('while claude waits for an answer', async () => {
    act(() => useBoardStore.getState().applySnapshot([card('NeedsPermission', 'needs-you')]))
    await render()
    expect(shown()).toContain(WORDS.answerClaudeFirst)
    expect(named('Terminal').map(textIn)).toEqual([])
  })

  it.each([
    ['a text over 500 characters', 'a'.repeat(501), WORDS.tooLongForChat],
    ['a text only Terminal can send', '!ls', WORDS.sendInTerminal]
  ])('for %s, which keeps its reason and Copy', async (_name, text, reason) => {
    await render()
    type(text)
    expect(shown()).toContain(reason)
    expect(named(WORDS.copy)).not.toHaveLength(0)
    expect(named('Terminal').map(textIn)).toEqual([])
  })

  it.each(CHAT_SEND_REFUSALS)('after a Send refused with %s', async (code) => {
    refusal = { 'chat.send': code }
    await render()
    await send('fix it')
    expect(requests).toEqual(['chat.send'])
    expect(shown()).toContain(REASONS[code] ?? 'Not sent')
    expect(shown()).toContain('Not sent')
    expect(named('Terminal').map(textIn)).toEqual([])
  })

  it('after a Send with no answer', async () => {
    refusal = { 'chat.send': 'rpc_timeout' }
    await render()
    await send('fix it')
    expect(shown()).toContain('No answer. It may have arrived.')
    expect(named('Terminal').map(textIn)).toEqual([])
  })

  it('after a Stop refused with stop_menu_open', async () => {
    act(() => useBoardStore.getState().applySnapshot([card('Working', 'working')]))
    refusal = { 'chat.stop': 'stop_menu_open' }
    await render()
    await act(async () => (named(WORDS.stop)[0]?.props.onPress as () => void)())
    await flush()
    expect(shown()).toContain(WORDS.stopMenuOpen)
    expect(named('Terminal').map(textIn)).toEqual([])
  })
})
