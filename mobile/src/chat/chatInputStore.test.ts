// The message box (spec 2026-12-23 M1), on the real board and chat bindings.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatItem } from '@shared/remote/chat'
import type { MainFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindBoard } from '../screens/boardBinding'
import { useBoardStore } from '../screens/boardStore'
import { bindChat } from './chatBinding'
import { useChatInputStore, type PendingMessage } from './chatInputStore'
import { chatKey, useChatStore } from './chatStore'

const T = 't1'
const KEY = chatKey({ kind: 'live', terminalId: T })

const card: RemoteSession = {
  id: 's1',
  sessionName: 'one',
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
}

const prompt = (id: string, text: string): ChatItem => ({ kind: 'prompt', id, text, cut: false })
const command = (id: string, name: string): ChatItem => ({ kind: 'command', id, name })

let listeners: Set<(f: MainFrame) => void>
let calls: Array<{
  command: string
  input: unknown
  resolve(v: unknown): void
  reject(e: unknown): void
}>
let unbind: Array<() => void>

const client = {
  request: (command: string, input: unknown) =>
    new Promise((resolve, reject) => calls.push({ command, input, resolve, reject })),
  onFrame: (l: (f: MainFrame) => void) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }
} as unknown as Client

const emit = (frame: MainFrame): void => listeners.forEach((l) => l(frame))
const store = (): ReturnType<typeof useChatInputStore.getState> => useChatInputStore.getState()
const textNow = (): string | undefined => store().entries[T]?.text
const pending = (): PendingMessage[] => store().entries[T]?.pending ?? []
const last = (): PendingMessage | undefined => pending().at(-1)
const kindNow = (): string | undefined => last()?.state.kind
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/** A page landed: it names the session and gives its items. */
const showItems = (items: ChatItem[]): void =>
  useChatStore.setState((s) => {
    const entry = s.entries[KEY]
    if (entry === undefined) throw new Error('no chat entry')
    const landed = { ...entry, sessionId: 's1', items, landed: entry.landed + 1 }
    return { entries: { ...s.entries, [KEY]: landed } }
  })

/** The view opened anew, its first page still on the way. */
function unload(): void {
  useChatStore.getState().close(KEY)
  useChatStore.getState().open(KEY, { kind: 'live', terminalId: T }, client)
}

/** Types `text` and taps Send; the request stays open. */
function tap(text: string): void {
  store().setText(T, text)
  void store().send(T, client)
}

async function answerOk(): Promise<void> {
  calls.at(-1)?.resolve({ sent: true })
  await settle()
}

async function fail(error: unknown): Promise<void> {
  calls.at(-1)?.reject(error)
  await settle()
}

beforeEach(() => {
  listeners = new Set()
  calls = []
  useBoardStore.getState().clear()
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useChatInputStore.setState({ entries: {} })
  useChatStore.getState().close(KEY)
  unbind = [bindBoard(client), bindChat(client)]
  emit({ type: 'state.snapshot', sessions: [card] })
  useChatStore.getState().open(KEY, { kind: 'live', terminalId: T }, client)
  showItems([]) // the conversation is loaded, and empty
})

afterEach(() => unbind.forEach((off) => off()))

describe('M1: Send', () => {
  it('makes one chat.send with the text and turns sending', () => {
    tap('fix it')
    expect(calls.map((c) => [c.command, c.input])).toEqual([
      ['chat.send', { body: { terminalId: T, text: 'fix it' } }]
    ])
    expect(last()).toMatchObject({ text: 'fix it', state: { kind: 'sending' } })
    expect(textNow()).toBe('')
  })

  it('a second tap while sending makes no request', () => {
    tap('fix it')
    void store().send(T, client)
    expect(calls).toHaveLength(1)
  })

  it('sends nothing for no entry or a text the rule refuses', async () => {
    await store().send(T, client)
    for (const text of ['', '   ', '!ls', 'a'.repeat(501)]) {
      tap(text)
      expect(textNow() ?? '').toBe(text)
      expect(pending()).toEqual([])
    }
    expect(calls).toHaveLength(0)
  })

  it('a line break, typed or pasted, becomes one space', () => {
    store().setText(T, 'a\r\nb\nc\rd')
    expect(textNow()).toBe('a b c d')
  })

  it('ok empties the box and notes what was sent', async () => {
    showItems([prompt('p1', 'earlier'), { kind: 'interrupted', id: 'i1' }])
    tap('fix it')
    await answerOk()
    expect(textNow()).toBe('')
    expect(last()).toMatchObject({ text: 'fix it', working: true, state: { kind: 'sent' } })
    expect(last()?.after).toBe('i1')
  })

  it('working is what the card was at the tap, and after is null with no item', async () => {
    emit({ type: 'state.snapshot', sessions: [{ ...card, status: 'Idle', column: 'idle' }] })
    tap('fix it')
    emit({ type: 'state.snapshot', sessions: [card] })
    await answerOk()
    expect(last()).toMatchObject({ text: 'fix it', working: false, state: { kind: 'sent' } })
    expect(last()?.after).toBeNull()
  })

  it('an edit made while sending survives the ok', async () => {
    tap('fix it')
    store().setText(T, 'fix it and test')
    expect(last()).toMatchObject({ text: 'fix it', state: { kind: 'sending' } })
    await answerOk()
    expect(textNow()).toBe('fix it and test')
    expect(last()).toMatchObject({ text: 'fix it', state: { kind: 'sent' } })
  })

  it('a refusal keeps the text and its code; Try again goes out again', async () => {
    tap('fix it')
    await fail(new RpcError('input_has_draft', 409))
    expect(last()?.state).toEqual({ kind: 'refused', code: 'input_has_draft' })
    expect(last()?.text).toBe('fix it')
    void store().retry(T, last()?.id ?? 0, client)
    expect(calls).toHaveLength(2)
    expect(last()).toMatchObject({ text: 'fix it', state: { kind: 'sending' } })
  })

  it.each([
    ['a timeout', new RpcError('rpc_timeout', null)],
    ['a closed socket', new RpcError('not_connected', null)],
    ['a rejection that is no RpcError', new Error('boom')]
  ])('%s is unknown: the text stays and nothing is sent again', async (_name, error) => {
    tap('fix it')
    await fail(error)
    expect(last()?.state).toEqual({ kind: 'unknown' })
    expect(last()?.text).toBe('fix it')
    expect(calls).toHaveLength(1)
  })

  it.each([
    ['refused', new RpcError('input_recent', 409)],
    ['unknown', new RpcError('rpc_timeout', null)]
  ])('an edit of the box leaves a %s message', async (kind, error) => {
    tap('fix it')
    await fail(error)
    store().setText(T, 'fix it now')
    expect(kindNow()).toBe(kind)
  })
})

describe('M1: the sent message', () => {
  it('stays on an edit of the box', async () => {
    tap('fix it')
    await answerOk()
    store().setText(T, 'n')
    expect(kindNow()).toBe('sent')
  })

  it('ends when a newer prompt with the sent text shows, whitespace collapsed', async () => {
    showItems([prompt('p1', 'earlier')])
    tap('  fix   it ')
    await answerOk()
    showItems([prompt('p1', 'earlier'), prompt('p2', 'fix it')])
    expect(pending()).toEqual([])
  })

  it('stays for other new items and for an older prompt with the same text', async () => {
    showItems([prompt('p1', 'fix it')])
    tap('fix it')
    await answerOk()
    showItems([prompt('p1', 'fix it'), prompt('p2', 'other'), { kind: 'interrupted', id: 'i' }])
    expect(kindNow()).toBe('sent')
  })

  it('ends at once when the message showed before the ok', async () => {
    tap('fix it')
    showItems([prompt('p1', 'fix it')])
    await answerOk()
    expect(pending()).toEqual([])
  })

  it('ends when a newer command item is the sent slash command, argument or not', async () => {
    tap(' /review  the diff ')
    await answerOk()
    showItems([command('c1', '/review')])
    expect(pending()).toEqual([])
  })

  it('stays for another newer command and for an older run of the same one', async () => {
    showItems([command('c1', '/review')])
    tap('/review the diff')
    await answerOk()
    showItems([command('c1', '/review'), command('c2', '/reviewer'), command('c3', '/clear')])
    expect(kindNow()).toBe('sent')
  })

  it('stays when Show more loads an older prompt with the same text', async () => {
    showItems([{ kind: 'interrupted', id: 'i1' }])
    tap('fix it')
    await answerOk()
    showItems([prompt('p0', 'fix it'), { kind: 'interrupted', id: 'i1' }])
    expect(kindNow()).toBe('sent')
  })

  it.each<[string, string, ChatItem, ChatItem]>([
    ['prompt', 'fix it', prompt('p1', 'fix it'), prompt('p2', 'fix it')],
    ['command', '/review x', command('c1', '/review'), command('c2', '/review')]
  ])(
    'a tools item that changes its id while claude works does not end it (%s)',
    async (_kind, text, older, sent) => {
      // A tools item has the id of its newest call, so the next call replaces it.
      const tools = (id: string): ChatItem => ({
        kind: 'tools',
        id,
        names: ['Bash'],
        more: false,
        count: 1
      })
      const answer: ChatItem = { kind: 'interrupted', id: 'i1' }
      showItems([older, answer, tools('t1')])
      tap(text)
      await answerOk()
      showItems([older, answer, tools('t2')])
      expect(kindNow()).toBe('sent')
      showItems([older, answer, tools('t2'), sent])
      expect(pending()).toEqual([])
    }
  )

  it('ends when the held items were replaced and the item at the tap is gone', async () => {
    showItems([prompt('p1', 'earlier')])
    tap('fix it')
    await answerOk()
    showItems([prompt('p9', 'fix it')])
    expect(pending()).toEqual([])
  })
})

describe('M1: sent with no page loaded at the tap', () => {
  const answer: ChatItem = { kind: 'interrupted', id: 'i1' }
  const land: Array<[string, (page: ChatItem[]) => Promise<void>]> = [
    [
      'after the ok',
      async (page) => {
        await answerOk()
        showItems(page)
      }
    ],
    [
      'before the ok',
      async (page) => {
        showItems(page)
        await answerOk()
      }
    ]
  ]

  it.each(land)(
    'a first page landing %s, whose newest prompt is another one, is the baseline',
    async (_when, first) => {
      const old = [prompt('p1', 'continue'), prompt('p2', 'other'), answer]
      unload()
      tap('continue')
      await first(old)
      expect(kindNow()).toBe('sent')
      showItems([...old, prompt('p3', 'continue')])
      expect(pending()).toEqual([])
    }
  )

  it.each(land)(
    'a first page landing %s that ends with the sent message ends it',
    async (_w, first) => {
      unload()
      tap('continue')
      await first([prompt('p1', 'other'), prompt('p2', 'continue'), answer])
      expect(pending()).toEqual([])
    }
  )

  it('a first page that ends with the sent slash command ends it', async () => {
    unload()
    tap('/review the diff')
    await answerOk()
    showItems([prompt('p1', 'other'), command('c1', '/review')])
    expect(pending()).toEqual([])
  })

  it('an empty first page is the baseline', async () => {
    unload()
    tap('continue')
    await answerOk()
    showItems([])
    expect(kindNow()).toBe('sent')
    showItems([prompt('p1', 'continue')])
    expect(pending()).toEqual([])
  })

  it('a view opened anew, with no page yet, sets no baseline', async () => {
    unload()
    tap('continue')
    await answerOk()
    unload()
    showItems([prompt('p1', 'continue'), prompt('p2', 'other')])
    expect(kindNow()).toBe('sent')
  })
})

describe('M1: what drops a box', () => {
  it('a reconnect (the board emptied, then a snapshot with the terminal) keeps the text', () => {
    store().setText(T, 'hello')
    useConnectionStore.setState({ state: 'connecting' })
    expect(useBoardStore.getState().sessions).toEqual({})
    useConnectionStore.setState({ state: 'connected' })
    emit({ type: 'state.snapshot', sessions: [card] })
    expect(textNow()).toBe('hello')
  })

  it('a session.removed keeps it', () => {
    store().setText(T, 'hello')
    emit({
      type: 'state.delta',
      delta: { type: 'session.removed', id: card.id, sessionName: 'one', projectPath: '/p' }
    })
    expect(textNow()).toBe('hello')
  })

  it('a snapshot without the terminal drops it, and only it', () => {
    store().setText(T, 'hello')
    store().setText('t2', 'other')
    emit({ type: 'state.snapshot', sessions: [{ ...card, id: 's2', terminalId: 't2' }] })
    expect(store().entries[T]).toBeUndefined()
    expect(store().entries['t2']?.text).toBe('other')
  })

  it('a late answer for a dropped box changes nothing, not even a box typed anew', async () => {
    tap('fix it')
    emit({ type: 'state.snapshot', sessions: [] })
    await answerOk()
    expect(store().entries[T]).toBeUndefined()

    tap('one')
    emit({ type: 'state.snapshot', sessions: [] })
    tap('two')
    calls[1]?.resolve({ sent: true })
    await settle()
    expect(pending()).toMatchObject([{ text: 'two', state: { kind: 'sending' } }])
    expect(textNow()).toBe('')
  })
})
