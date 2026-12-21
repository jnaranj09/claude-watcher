// The phone's fail-closed answer boundary and the store's per-open identity (spec 2026-12-16
// "Phone", "Wire"; `zod-boundaries.md`: the phone parses `chat.*` answers again).
// - `chatData.ts`: a `chat.page` or `chat.item` answer that does not parse rejects with
//   `BadAnswerError`, and through the store nothing of it is held: the view is `failed` with
//   `bad_answer`.
// - `chatStore.ts`: an answer for an entry that was closed and opened again (the screen left and
//   came back while a pull was in flight) is dropped: it neither merges into the new entry nor
//   clears its `inFlight`, so two newest pulls never run at once (I8b single flight).
// A fake client whose every `request` waits until the test settles it.
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatItem, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { BadAnswerError } from '../screens/remoteData'
import { loadChatItem, loadChatPage } from './chatData'
import { useChatStore, type ChatEntry } from './chatStore'

const SESSION = '0f170000-0000-4000-8000-0000000000b1'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't9' }
const KEY = 'live:t9'

const item: ChatItem = {
  kind: 'answer',
  id: `100:0f170000-0000-4000-8000-0000000000c1`,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: 'hello' }] }],
  blocksCut: false,
  raw: 'hello',
  cut: false
}

interface Pending {
  command: string
  answer(value: unknown): void
  refuse(error: unknown): void
}

/** A client that records each request and leaves it open for the test. */
function heldClient(): { client: Client; held: Pending[] } {
  const held: Pending[] = []
  const request = (command: string): Promise<unknown> =>
    new Promise((answer, refuse) => void held.push({ command, answer, refuse }))
  return { client: { request } as unknown as Client, held }
}

/** A client whose one answer is `value`. */
const answering = (value: unknown): Pick<Client, 'request'> =>
  ({ request: () => Promise.resolve(value) }) as unknown as Pick<Client, 'request'>

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
const shown = (): ChatEntry | undefined => useChatStore.getState().entries[KEY]
const pageCount = (held: readonly Pending[]): number =>
  held.filter((p) => p.command === 'chat.page').length

function at(held: readonly Pending[], n: number): Pending {
  const p = held[n]
  if (p === undefined) throw new Error(`no request ${n}`)
  return p
}

afterEach(() => {
  useChatStore.getState().close(KEY)
})

describe('chatData: an answer that does not parse is a BadAnswerError', () => {
  it.each([
    ['no gap', { sessionId: SESSION, items: [], earlier: null }],
    ['an extra key', { sessionId: SESSION, items: [], earlier: null, gap: false, path: '/x' }],
    [
      'an item of an unknown kind',
      { sessionId: SESSION, items: [{ kind: 'html', id: 'x' }], earlier: null, gap: false }
    ],
    ['not an object', 'page']
  ])('chat.page with %s rejects', async (_n, value) => {
    await expect(loadChatPage(answering(value), TARGET)).rejects.toBeInstanceOf(BadAnswerError)
  })

  it.each([
    ['text not a string', { text: 5 }],
    ['an extra key', { text: 'x', raw: 'x' }]
  ])('chat.item with %s rejects', async (_n, value) => {
    await expect(loadChatItem(answering(value), TARGET, item.id)).rejects.toBeInstanceOf(
      BadAnswerError
    )
  })

  it('a malformed page reaches the store as failed, bad_answer, with nothing held', async () => {
    const { client, held } = heldClient()
    useChatStore.getState().open(KEY, TARGET, client)
    useChatStore.getState().setMode(KEY, 'chat')
    at(held, 0).answer({ sessionId: SESSION, items: [item, { kind: 'html' }], earlier: null })
    await tick()
    expect(shown()).toMatchObject({
      phase: 'failed',
      failure: 'bad_answer',
      items: [],
      sessionId: null
    })
  })
})

describe('chatStore: a late answer for a closed and reopened view is dropped', () => {
  /** Opens the view, starts a pull, leaves the screen and comes back: a second pull starts. */
  async function reopenedDuringPull(): Promise<Pending[]> {
    const { client, held } = heldClient()
    useChatStore.getState().open(KEY, TARGET, client)
    useChatStore.getState().setMode(KEY, 'chat')
    useChatStore.getState().close(KEY)
    useChatStore.getState().open(KEY, TARGET, client)
    useChatStore.getState().setMode(KEY, 'chat')
    await tick()
    expect(pageCount(held)).toBe(2)
    return held
  }

  it('the old answer is not merged and leaves the new pull in flight', async () => {
    const held = await reopenedDuringPull()
    at(held, 0).answer({ sessionId: SESSION, items: [item], earlier: null, gap: false })
    await tick()
    expect(shown()).toMatchObject({ items: [], inFlight: true, phase: 'loading' })
    useChatStore.getState().ask(KEY)
    await tick()
    expect(pageCount(held)).toBe(2)
  })

  it('the old failure does not fail the new entry nor clear its pull', async () => {
    const held = await reopenedDuringPull()
    at(held, 0).refuse(new RpcError('rpc_timeout', null))
    await tick()
    expect(shown()).toMatchObject({ inFlight: true, phase: 'loading', failure: null })
  })

  it('the new answer still lands, then the ask made meanwhile pulls exactly once more', async () => {
    const held = await reopenedDuringPull()
    at(held, 0).answer({ sessionId: SESSION, items: [], earlier: null, gap: false })
    useChatStore.getState().ask(KEY)
    at(held, 1).answer({ sessionId: SESSION, items: [item], earlier: null, gap: false })
    await tick()
    expect(shown()).toMatchObject({ items: [item], phase: 'loading', inFlight: true })
    expect(pageCount(held)).toBe(3)
  })
})
