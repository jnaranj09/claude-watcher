// Invariant I8 of the phone Chat view (spec 2026-12-16 "Invariants", machine M1; model ChatSync2
// `FreshWhenQuiet`, E1, D13): settled and quiet with Chat shown, the view shows the newest item of
// the terminal's current session, `/clear` included. (a) The `ChatSyncNoRebindReload` trace fed as
// the real `/clear` frames, in both orders (`session.updated` new then `session.removed` old, and the
// reverse): exactly one newest pull, the new session replaces all, the status row is back, and a
// later `chat.changed` still pulls. (b) Terminal mode: `chat.changed`, a session-id delta and
// `welcome` while hidden, then a switch to Chat → exactly one `chat.page` and the newest item
// shown; no event while hidden → the switch sends nothing.
// The real terminal screen, the real board and chat bindings, a fake client: `welcome` reaches the
// phone as the connection store's frame (the real client never hands it to `onFrame`).
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatItem, ChatPage } from '@shared/remote/chat'
import { PROTOCOL_VERSION, type MainFrame, type RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindBoard } from '../screens/boardBinding'
import { useBoardStore } from '../screens/boardStore'
import { ClientProvider } from '../screens/ClientContext'
import { useNavStore } from '../screens/navStore'
import { TerminalScreen } from '../screens/TerminalScreen'
import { bindChat } from './chatBinding'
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
const S1 = '0f170000-0000-4000-8000-0000000000a1'
const S2 = '0f170000-0000-4000-8000-0000000000a2'

const card = (id: string, over: Partial<RemoteSession> = {}): RemoteSession => ({
  id,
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
const uuid = (n: number): string => `0f170000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const answer = (n: number): ChatItem => ({
  kind: 'answer',
  id: `${n * 100}:${uuid(n)}`,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: `a${n}` }] }],
  blocksCut: false,
  raw: `a${n}`,
  cut: false
})
const page = (sessionId: string, items: ChatItem[]): ChatPage => ({
  sessionId,
  items,
  earlier: null,
  gap: false
})

interface Pull {
  before: string | undefined
  resolve(v: unknown): void
}

let pulls: Pull[]
let emit: (frame: MainFrame) => void
let unbind: Array<() => void>
const mounted: ReactTestRenderer[] = []

function fakeClient(): Client {
  const listeners = new Set<(f: MainFrame) => void>()
  emit = (frame) => listeners.forEach((l) => l(frame))
  return {
    send: () => true,
    onFrame: (l: (f: MainFrame) => void) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    request: (command: string, input?: object) =>
      new Promise((resolve) => {
        if (command !== 'chat.page') return
        const body = (input as { body: { before?: string } }).body
        pulls.push({ before: body.before, resolve })
      })
  } as unknown as Client
}

const flush = (): Promise<void> =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
const newestPulls = (): Pull[] => pulls.filter((p) => p.before === undefined)
const answerLast = async (body: ChatPage): Promise<void> => {
  const last = newestPulls()[newestPulls().length - 1]
  if (last === undefined) throw new Error('no pull to answer')
  last.resolve(body)
  await flush()
}
const deliver = async (frame: MainFrame): Promise<void> => {
  act(() => emit(frame))
  await flush()
}
const removed = (id: string): MainFrame => ({
  type: 'state.delta',
  delta: { type: 'session.removed', id, sessionName: 'fix-auth', projectPath: '/p' }
})
const updated = (c: RemoteSession): MainFrame => ({
  type: 'state.delta',
  delta: { type: 'session.updated', ...c }
})

const has = (tree: ReactTestRenderer, testID: string): boolean =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === testID).length > 0
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
/** The Chat / Terminal segment of the mode switch. */
function segment(tree: ReactTestRenderer, label: string): ReactTestInstance {
  return tree.root.find(
    (n) =>
      String(n.type) === 'Pressable' &&
      n.props.accessibilityRole === 'radio' &&
      (n.props.accessibilityLabel === label || textIn(n) === label)
  )
}
async function switchTo(tree: ReactTestRenderer, label: 'Chat' | 'Terminal'): Promise<void> {
  act(() => (segment(tree, label).props.onPress as () => void)())
  await flush()
}

async function render(mode: 'chat' | 'terminal'): Promise<ReactTestRenderer> {
  const client = fakeClient()
  unbind = [bindBoard(client), bindChat(client)]
  act(() => emit({ type: 'state.snapshot', sessions: [card(S1)] }))
  useNavStore.getState().setMode(T, mode)
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <TerminalScreen terminalId={T} />
      </ClientProvider>
    )
  })
  await flush()
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}

beforeEach(() => {
  pulls = []
  unbind = []
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().clear()
  useNavStore.setState({ route: { name: 'terminal', terminalId: T } })
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
  for (const off of unbind) off()
  useChatStore.getState().close(`live:${T}`)
})

describe('I8 (a): /clear while Chat shows, both frame orders', () => {
  it.each([
    ['updated (new) then removed (old)', [updated(card(S2)), removed(S1)]],
    ['removed (old) then updated (new)', [removed(S1), updated(card(S2))]]
  ])(
    '%s: exactly one newest pull for /clear, the new session replaces all, status row back, chat.changed still pulls',
    async (_n, frames) => {
      const tree = await render('chat')
      expect(newestPulls()).toHaveLength(1)
      await answerLast(page(S1, [answer(1)]))
      expect(has(tree, `chat-copy-${answer(1).id}`)).toBe(true)
      for (const frame of frames) await deliver(frame)
      expect(newestPulls()).toHaveLength(2)
      await answerLast(page(S2, [answer(5)]))
      // The second /clear frame changes nothing: no re-ask for a session id already asked for.
      expect(newestPulls()).toHaveLength(2)
      expect(has(tree, `chat-copy-${answer(5).id}`)).toBe(true)
      expect(has(tree, `chat-copy-${answer(1).id}`)).toBe(false)
      expect(has(tree, 'chat-status-row')).toBe(true)
      await deliver({ type: 'chat.changed', terminalId: T })
      expect(newestPulls()).toHaveLength(3)
    }
  )

  it('a chat.changed for another terminal is ignored', async () => {
    await render('chat')
    await answerLast(page(S1, [answer(1)]))
    await deliver({ type: 'chat.changed', terminalId: 't2' })
    expect(newestPulls()).toHaveLength(1)
  })
})

describe('I8 (b): asks while Terminal shows only mark the view stale', () => {
  it('chat.changed, a session-id delta and welcome while hidden → the switch to Chat sends exactly one chat.page', async () => {
    const tree = await render('chat')
    await answerLast(page(S1, [answer(1)]))
    await switchTo(tree, 'Terminal')
    await deliver({ type: 'chat.changed', terminalId: T })
    await deliver(updated(card(S2)))
    await deliver(removed(S1))
    act(() => {
      useConnectionStore.getState().apply({ type: 'transport', event: { kind: 'connecting' } }, 0)
      useConnectionStore.getState().apply(
        {
          type: 'frame',
          frame: { type: 'welcome', ok: true, protocolVersion: PROTOCOL_VERSION, appVersion: 'd' }
        },
        0
      )
    })
    await flush()
    expect(newestPulls()).toHaveLength(1)
    await switchTo(tree, 'Chat')
    expect(newestPulls()).toHaveLength(2)
    await answerLast(page(S2, [answer(7)]))
    expect(has(tree, `chat-copy-${answer(7).id}`)).toBe(true)
    expect(newestPulls()).toHaveLength(2)
  })

  it('no event while hidden → the switch back to Chat sends nothing', async () => {
    const tree = await render('chat')
    await answerLast(page(S1, [answer(1)]))
    await switchTo(tree, 'Terminal')
    await switchTo(tree, 'Chat')
    expect(newestPulls()).toHaveLength(1)
    expect(has(tree, `chat-copy-${answer(1).id}`)).toBe(true)
  })
})
