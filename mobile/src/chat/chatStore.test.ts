// Invariants I4 and I8b (c)–(e) of the phone Chat view (spec 2026-12-16 "Invariants", "Phone",
// machines M1/M2; model ChatSync `NoMix`, G4, G6, E3). I4: the phone never holds two sessions'
// items; an earlier answer is kept only for the same session and the held cursor (the
// `ChatSyncNoSidCheck` trace replayed). I8b: (c) Show more → `cursor_stale` → the held `earlier` is
// null, `gap` true, and exactly one newest `chat.page` is sent; (d) Show more → an answer with no
// items and a lower `earlier` → items unchanged, `earlier` replaced; (e) a same-session newest page
// with no items → the held items, `earlier` and `gap` unchanged.
// A fake client whose every `request` waits until the test answers it.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatItem, ChatPage, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { useChatStore } from './chatStore'

const S1 = '0f170000-0000-4000-8000-0000000000a1'
const S2 = '0f170000-0000-4000-8000-0000000000a2'
const KEY = 'live:t1'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }

const uuid = (n: number): string => `0f170000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const answer = (n: number): ChatItem => ({
  kind: 'answer',
  id: `${n * 100}:${uuid(n)}`,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: `a${n}` }] }],
  blocksCut: false,
  raw: `a${n}`,
  cut: false
})
const page = (
  sessionId: string,
  items: ChatItem[],
  earlier: string | null = null,
  gap = false
): ChatPage => ({ sessionId, items, earlier, gap })

interface Call {
  command: string
  body: { target: ChatTarget; before?: string; itemId?: string }
  resolve(value: unknown): void
  reject(error: unknown): void
}

function fakeClient(): { client: Client; calls: Call[] } {
  const calls: Call[] = []
  const client = {
    request: (command: string, input?: object) =>
      new Promise((resolve, reject) => {
        calls.push({ command, body: (input as { body: Call['body'] }).body, resolve, reject })
      }),
    onFrame: () => () => undefined,
    send: () => true
  }
  return { client: client as unknown as Client, calls }
}

const pages = (calls: readonly Call[]): Call[] => calls.filter((c) => c.command === 'chat.page')
const newest = (calls: readonly Call[]): Call[] =>
  pages(calls).filter((c) => c.body.before === undefined)
const earlierCalls = (calls: readonly Call[]): Call[] =>
  pages(calls).filter((c) => c.body.before !== undefined)
const last = <T>(list: readonly T[]): T => {
  const x = list[list.length - 1]
  if (x === undefined) throw new Error('no call')
  return x
}
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

type Entry = {
  sessionId: string | null
  items: ChatItem[]
  earlier: string | null
  gap: boolean
  phase: string
  inFlight: boolean
  dirty: boolean
}
const entry = (): Entry =>
  (useChatStore.getState() as unknown as { entries: Record<string, Entry> }).entries[KEY] as Entry
const ids = (): string[] => entry().items.map((i) => i.id)

/** Open the Chat view of t1, shown, and answer its first newest pull with `first`. */
async function openWith(first: ChatPage): Promise<{ calls: Call[] }> {
  const { client, calls } = fakeClient()
  useChatStore.getState().open(KEY, TARGET, client)
  useChatStore.getState().setMode(KEY, 'chat')
  await flush()
  expect(newest(calls)).toHaveLength(1)
  last(newest(calls)).resolve(first)
  await flush()
  return { calls }
}

afterEach(() => {
  useChatStore.getState().close(KEY)
})

describe('I4: never two sessions in one view (the ChatSyncNoSidCheck trace)', () => {
  it('an earlier page of session 1 that lands after /clear and the pull of session 2 is dropped', async () => {
    const { calls } = await openWith(page(S1, [answer(3), answer(4)], 'c1'))
    useChatStore.getState().showMore(KEY)
    await flush()
    const older = last(earlierCalls(calls))
    expect(older.body.before).toBe('c1')
    // `/clear`: the board says the terminal has another session; the newest pull is session 2.
    useChatStore.getState().ask(KEY)
    await flush()
    last(newest(calls)).resolve(page(S2, [answer(20)]))
    await flush()
    older.resolve(page(S1, [answer(1), answer(2)]))
    await flush()
    expect(entry().sessionId).toBe(S2)
    expect(ids()).toEqual([answer(20).id])
  })

  it('an earlier page for the same session and the held cursor is kept, before the held items', async () => {
    const { calls } = await openWith(page(S1, [answer(3), answer(4)], 'c1'))
    useChatStore.getState().showMore(KEY)
    await flush()
    last(earlierCalls(calls)).resolve(page(S1, [answer(1), answer(2)], 'c0'))
    await flush()
    expect(ids()).toEqual([answer(1), answer(2), answer(3), answer(4)].map((i) => i.id))
    expect(entry().earlier).toBe('c0')
  })

  it('an earlier page whose cursor is no longer held (a newest page replaced all) is dropped', async () => {
    const { calls } = await openWith(page(S1, [answer(3), answer(4)], 'c1'))
    useChatStore.getState().showMore(KEY)
    await flush()
    const older = last(earlierCalls(calls))
    useChatStore.getState().ask(KEY)
    await flush()
    last(newest(calls)).resolve(page(S1, [answer(30), answer(31)], 'c9'))
    await flush()
    older.resolve(page(S1, [answer(1), answer(2)], null))
    await flush()
    expect(ids()).toEqual([answer(30).id, answer(31).id])
    expect(entry().earlier).toBe('c9')
  })

  it('a newest page of another session replaces everything held', async () => {
    const { calls } = await openWith(page(S1, [answer(3), answer(4)], 'c1', false))
    useChatStore.getState().ask(KEY)
    await flush()
    last(newest(calls)).resolve(page(S2, [answer(4)], null, true))
    await flush()
    expect(entry()).toMatchObject({ sessionId: S2, earlier: null, gap: true })
    expect(ids()).toEqual([answer(4).id])
  })
})

describe('I8b (c)–(e): earlier pages and empty pages', () => {
  it('(c) Show more → cursor_stale: earlier null, gap true, exactly one newest chat.page', async () => {
    const { calls } = await openWith(page(S1, [answer(3), answer(4)], 'c1'))
    useChatStore.getState().showMore(KEY)
    await flush()
    const before = newest(calls).length
    last(earlierCalls(calls)).reject(new RpcError('cursor_stale', 409))
    await flush()
    expect(entry().earlier).toBeNull()
    expect(entry().gap).toBe(true)
    expect(newest(calls)).toHaveLength(before + 1)
    last(newest(calls)).resolve(page(S1, [answer(3), answer(4)], 'c1'))
    await flush()
    expect(newest(calls)).toHaveLength(before + 1)
    expect(ids()).toEqual([answer(3).id, answer(4).id])
  })

  it('(d) Show more → no items and a lower earlier: items unchanged, earlier replaced', async () => {
    const { calls } = await openWith(page(S1, [answer(3), answer(4)], 'v1.s.900.u'))
    useChatStore.getState().showMore(KEY)
    await flush()
    last(earlierCalls(calls)).resolve(page(S1, [], 'v1.s.400.u'))
    await flush()
    expect(ids()).toEqual([answer(3).id, answer(4).id])
    expect(entry().earlier).toBe('v1.s.400.u')
    expect(entry().gap).toBe(false)
  })

  it('(e) a same-session newest page with no items keeps the held items, earlier and gap', async () => {
    const { calls } = await openWith(page(S1, [answer(3), answer(4)], 'c1', false))
    useChatStore.getState().ask(KEY)
    await flush()
    last(newest(calls)).resolve(page(S1, [], 'c7', true))
    await flush()
    expect(ids()).toEqual([answer(3).id, answer(4).id])
    expect(entry().earlier).toBe('c1')
    expect(entry().gap).toBe(false)
  })
})
