// The Chat sync rules the locked tests do not reach (spec "Phone", M1 and M2, Ruling D):
// - an earlier pull's failure for a cursor no longer held (a newest page replaced all) changes
//   nothing on the new view, and the replace leaves Show more idle;
// - one `/clear` costs one extra newest pull, also when the new session's answer lands before the
//   old card's `session.removed`;
// - "left" (a board delta leaves no card for the terminal): reconnect and `chat.changed` pull
//   nothing, a pending `stale` sends nothing on the switch to Chat; a card coming back asks; a
//   reconnect while the card stays still pulls.
// The real board and chat bindings, a fake client whose every `request` waits for the test.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatItem, ChatPage, ChatTarget } from '@shared/remote/chat'
import { PROTOCOL_VERSION, type MainFrame, type RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindBoard } from '../screens/boardBinding'
import { useBoardStore } from '../screens/boardStore'
import { bindChat } from './chatBinding'
import { useChatStore } from './chatStore'

const T = 't1'
const KEY = `live:${T}`
const TARGET: ChatTarget = { kind: 'live', terminalId: T }
const S1 = '0f170000-0000-4000-8000-0000000000a1'
const S2 = '0f170000-0000-4000-8000-0000000000a2'
const S3 = '0f170000-0000-4000-8000-0000000000a3'

const uuid = (n: number): string => `0f170000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const answer = (n: number): ChatItem => ({
  kind: 'answer',
  id: `${n * 100}:${uuid(n)}`,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: `a${n}` }] }],
  blocksCut: false,
  raw: `a${n}`,
  cut: false
})
const page = (sessionId: string, items: ChatItem[], earlier: string | null = null): ChatPage => ({
  sessionId,
  items,
  earlier,
  gap: false
})
const card = (id: string): RemoteSession => ({
  id,
  sessionName: 'fix-auth',
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
})
const updated = (id: string): MainFrame => ({
  type: 'state.delta',
  delta: { type: 'session.updated', ...card(id) }
})
const removed = (id: string): MainFrame => ({
  type: 'state.delta',
  delta: { type: 'session.removed', id, sessionName: 'fix-auth', projectPath: '/p' }
})

interface Pull {
  before: string | undefined
  resolve(v: unknown): void
  reject(e: unknown): void
}

let pulls: Pull[]
let emit: (frame: MainFrame) => void
let unbind: Array<() => void>

function fakeClient(): Client {
  const listeners = new Set<(f: MainFrame) => void>()
  emit = (frame) => listeners.forEach((l) => l(frame))
  return {
    send: () => true,
    onFrame: (l: (f: MainFrame) => void) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    request: (_command: string, input?: object) =>
      new Promise((resolve, reject) => {
        const body = (input as { body: { before?: string } }).body
        pulls.push({ before: body.before, resolve, reject })
      })
  } as unknown as Client
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const newest = (): Pull[] => pulls.filter((p) => p.before === undefined)
const lastNewest = (): Pull => {
  const p = newest()[newest().length - 1]
  if (p === undefined) throw new Error('no newest pull')
  return p
}
const entry = (): { earlier: string | null; gap: boolean; earlierPhase: string } => {
  const e = useChatStore.getState().entries[KEY]
  if (e === undefined) throw new Error('no entry')
  return e
}
const reconnect = (): void => {
  useConnectionStore.getState().apply({ type: 'transport', event: { kind: 'connecting' } }, 0)
  useConnectionStore.getState().apply(
    {
      type: 'frame',
      frame: { type: 'welcome', ok: true, protocolVersion: PROTOCOL_VERSION, appVersion: 'd' }
    },
    0
  )
}

/** Board holds `cards`; the Chat view of t1 is open in `mode` and its first pull (if Chat) is
 *  answered with `first`. */
async function start(cards: string[], first: ChatPage, mode: 'chat' | 'terminal' = 'chat') {
  const client = fakeClient()
  unbind = [bindBoard(client), bindChat(client)]
  emit({ type: 'state.snapshot', sessions: cards.map(card) })
  useChatStore.getState().open(KEY, TARGET, client)
  useChatStore.getState().setMode(KEY, 'chat')
  await flush()
  lastNewest().resolve(first)
  await flush()
  useChatStore.getState().setMode(KEY, mode)
}

beforeEach(() => {
  pulls = []
  unbind = []
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().clear()
})
afterEach(() => {
  for (const off of unbind) off()
  useChatStore.getState().close(KEY)
})

describe('an earlier pull whose cursor is no longer held', () => {
  it('cursor_stale after a newest page of another session replaced all changes nothing', async () => {
    await start([S1], page(S1, [answer(3)], 'c1'))
    useChatStore.getState().showMore(KEY)
    await flush()
    const older = pulls.find((p) => p.before === 'c1')
    useChatStore.getState().ask(KEY)
    await flush()
    lastNewest().resolve(page(S2, [answer(20)], 'c9'))
    await flush()
    expect(entry().earlierPhase).toBe('idle')
    older?.reject(new RpcError('cursor_stale', 409))
    await flush()
    expect(entry()).toMatchObject({ earlier: 'c9', gap: false, earlierPhase: 'idle' })
    expect(newest()).toHaveLength(2)
  })

  it('another failure after the replace shows no earlier-page failure', async () => {
    await start([S1], page(S1, [answer(3)], 'c1'))
    useChatStore.getState().showMore(KEY)
    await flush()
    const older = pulls.find((p) => p.before === 'c1')
    useChatStore.getState().ask(KEY)
    await flush()
    lastNewest().resolve(page(S2, [answer(20)], 'c9'))
    await flush()
    older?.reject(new RpcError('rpc_timeout', null))
    await flush()
    expect(entry().earlierPhase).toBe('idle')
  })
})

describe('Ruling D: one /clear, one extra newest pull', () => {
  it.each([
    ['updated (new) then removed (old)', [updated(S2), removed(S1)]],
    ['removed (old) then updated (new)', [removed(S1), updated(S2)]]
  ])('%s, answered after both frames: two pulls in all', async (_n, frames) => {
    await start([S1], page(S1, [answer(1)]))
    for (const frame of frames) emit(frame)
    await flush()
    lastNewest().resolve(page(S2, [answer(5)]))
    await flush()
    expect(newest()).toHaveLength(2)
  })

  it('two cards at open (E1), the answer is the new session: one extra pull, none after', async () => {
    await start([S1, S2], page(S2, [answer(5)]))
    expect(newest()).toHaveLength(2)
    lastNewest().resolve(page(S2, [answer(5)]))
    await flush()
    emit(removed(S1))
    await flush()
    expect(newest()).toHaveLength(2)
  })

  it('the new session answers before the old card is removed: no third pull', async () => {
    await start([S1], page(S1, [answer(1)]))
    emit(updated(S2))
    await flush()
    expect(newest()).toHaveLength(2)
    lastNewest().resolve(page(S2, [answer(5)]))
    await flush()
    emit(removed(S1))
    await flush()
    expect(newest()).toHaveLength(2)
  })
})

describe('left: no card for the terminal after a delta', () => {
  it('a reconnect and a chat.changed pull nothing', async () => {
    await start([S1], page(S1, [answer(1)]))
    emit(removed(S1))
    await flush()
    reconnect()
    emit({ type: 'chat.changed', terminalId: T })
    await flush()
    expect(newest()).toHaveLength(1)
  })

  it('a stale view sends nothing on the switch to Chat', async () => {
    await start([S1], page(S1, [answer(1)]), 'terminal')
    emit({ type: 'chat.changed', terminalId: T })
    emit(removed(S1))
    await flush()
    useChatStore.getState().setMode(KEY, 'chat')
    await flush()
    expect(newest()).toHaveLength(1)
  })

  it('a card for the terminal coming back asks once', async () => {
    await start([S1], page(S1, [answer(1)]))
    emit(removed(S1))
    await flush()
    emit(updated(S3))
    await flush()
    expect(newest()).toHaveLength(2)
  })

  it('a reconnect while the card stays still pulls once', async () => {
    await start([S1], page(S1, [answer(1)]))
    reconnect()
    emit({ type: 'state.snapshot', sessions: [card(S1)] })
    await flush()
    expect(newest()).toHaveLength(2)
  })
})
