// Pending messages (spec 2026-12-23 "Phone", M1): one test per row, on the real board and chat
// bindings, with every page landing through the chat store's own pull.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatItem } from '@shared/remote/chat'
import type { MainFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindBoard } from '../screens/boardBinding'
import { useBoardStore } from '../screens/boardStore'
import { bindChat } from './chatBinding'
import { canRetry, useChatInputStore, type PendingMessage } from './chatInputStore'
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
const interrupted: ChatItem = { kind: 'interrupted', id: 'i1' }

interface Call {
  command: string
  input: unknown
  resolve(v: unknown): void
  reject(e: unknown): void
}

let listeners: Set<(f: MainFrame) => void>
let sends: Call[]
let pulls: Call[]
let unbind: Array<() => void>

const client = {
  request: (command: string, input: unknown) =>
    new Promise((resolve, reject) =>
      (command === 'chat.send' ? sends : pulls).push({ command, input, resolve, reject })
    ),
  onFrame: (l: (f: MainFrame) => void) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }
} as unknown as Client

const emit = (frame: MainFrame): void => listeners.forEach((l) => l(frame))
const store = (): ReturnType<typeof useChatInputStore.getState> => useChatInputStore.getState()
const pending = (): PendingMessage[] => store().entries[T]?.pending ?? []
const texts = (): string[] => pending().map((m) => m.text)
const kinds = (): string[] => pending().map((m) => m.state.kind)
const first = (): PendingMessage => pending()[0] as PendingMessage
const box = (): string | undefined => store().entries[T]?.text
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/** The newest page lands, through the chat store's pull. */
async function land(
  items: ChatItem[],
  queued: string[] = [],
  sessionId = 's1',
  earlier: string | null = null
): Promise<void> {
  // A pull already in flight is the one that lands; a second ask would only queue another.
  if (useChatStore.getState().entries[KEY]?.inFlight !== true) useChatStore.getState().ask(KEY)
  pulls.at(-1)?.resolve({
    sessionId,
    items,
    earlier,
    gap: false,
    ...(queued.length === 0 ? {} : { queued })
  })
  await settle()
}

function open(): void {
  useChatStore.getState().open(KEY, { kind: 'live', terminalId: T }, client)
  useChatStore.getState().setMode(KEY, 'chat')
}

/** The view opened anew, its first page still on the way. */
function unload(): void {
  useChatStore.getState().close(KEY)
  open()
}

function tap(text: string): void {
  store().setText(T, text)
  void store().send(T, client)
}

async function ok(): Promise<void> {
  sends.at(-1)?.resolve({ sent: true })
  await settle()
}

async function fail(error: unknown): Promise<void> {
  sends.at(-1)?.reject(error)
  await settle()
}

const refuse = (code: 'input_has_draft' | 'send_left_in_box' = 'input_has_draft'): Promise<void> =>
  fail(new RpcError(code, 409))

async function sent(text: string): Promise<void> {
  tap(text)
  await ok()
}

const status = (value: string): void =>
  emit({ type: 'state.snapshot', sessions: [{ ...card, status: value }] })

beforeEach(async () => {
  listeners = new Set()
  sends = []
  pulls = []
  useBoardStore.getState().clear()
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useChatInputStore.setState({ entries: {} })
  useChatStore.getState().close(KEY)
  unbind = [bindBoard(client), bindChat(client)]
  emit({ type: 'state.snapshot', sessions: [card] })
  open()
  await land([])
})

afterEach(() => {
  unbind.forEach((off) => off())
  useChatStore.getState().close(KEY)
})

describe('Send', () => {
  it('empties the box, adds a sending message and makes one request', () => {
    tap('fix it')
    expect(box()).toBe('')
    expect(first()).toMatchObject({
      text: 'fix it',
      working: true,
      after: null,
      sessionId: 's1',
      state: { kind: 'sending' }
    })
    expect(sends.map((c) => c.input)).toEqual([{ body: { terminalId: T, text: 'fix it' } }])
  })

  it.each<[string, () => void]>([
    ['another message is sending', () => tap('first')],
    ['not connected', () => useConnectionStore.setState({ state: 'connecting' })],
    ['claude waits for an answer', () => status('NeedsPermission')]
  ])('does nothing while %s, and keeps the text', (_when, arrange) => {
    arrange()
    const requests = sends.length
    store().setText(T, 'second')
    void store().send(T, client)
    expect(sends).toHaveLength(requests)
    expect(box()).toBe('second')
  })

  it.each(['', '   ', '!ls', 'a'.repeat(501)])('sends nothing for the text %j', (text) => {
    tap(text)
    expect([sends.length, pending().length, box() ?? '']).toEqual([0, 0, text])
  })

  it('a line break becomes one space', () => {
    store().setText(T, 'a\r\nb\nc\rd')
    expect(box()).toBe('a b c d')
  })
})

describe('the answer', () => {
  it('ok is sent, and what was typed meanwhile stays', async () => {
    tap('fix it')
    store().setText(T, 'next')
    await ok()
    expect([kinds(), box()]).toEqual([['sent'], 'next'])
  })

  it('a refusal keeps the message and its code', async () => {
    tap('fix it')
    await refuse()
    expect(first().state).toEqual({ kind: 'refused', code: 'input_has_draft' })
    expect(box()).toBe('')
  })

  it.each([
    ['a timeout', new RpcError('rpc_timeout', null)],
    [
      'a closed socket, as after the app went to the background',
      new RpcError('not_connected', null)
    ],
    ['a rejection that is no RpcError', new Error('boom')]
  ])('%s is unknown: the message stays and nothing is sent again', async (_name, error) => {
    tap('fix it')
    await fail(error)
    expect([kinds(), texts(), sends.length]).toEqual([['unknown'], ['fix it'], 1])
  })

  it('ok looks at the held items at once', async () => {
    tap('fix it')
    await land([prompt('p1', 'fix it')])
    expect(kinds()).toEqual(['sending'])
    await ok()
    expect(pending()).toEqual([])
  })
})

describe('a message ends on its item', () => {
  it.each(['sent', 'unknown'])('a %s one ends on a newer item with its text', async (kind) => {
    tap('  fix   it ')
    await (kind === 'sent' ? ok() : fail(new RpcError('rpc_timeout', null)))
    await land([prompt('p1', 'fix it')])
    expect(pending()).toEqual([])
  })

  it('the same text twice: two bubbles, each ends with its own item', async () => {
    await sent('continue')
    await sent('continue')
    await land([prompt('p1', 'continue')], ['continue'])
    expect(pending()).toHaveLength(1)
    await land([prompt('p1', 'continue')])
    expect(pending()).toHaveLength(1)
    await land([prompt('p1', 'continue'), prompt('p2', 'continue')])
    expect(pending()).toEqual([])
  })

  it('a slash command ends on its command item', async () => {
    await sent('/review the diff')
    await land([command('c1', '/review')])
    expect(pending()).toEqual([])
  })

  it('a sent one takes the item before an older unknown one', async () => {
    tap('continue')
    await fail(new RpcError('rpc_timeout', null))
    await sent('continue')
    await land([prompt('p1', 'continue')])
    expect(kinds()).toEqual(['unknown'])
  })

  it('claimed ids are forgotten once nothing is pending', async () => {
    await sent('continue')
    await land([prompt('p1', 'continue')])
    expect(store().entries[T]?.claimed).toEqual([])
  })
})

describe('no page at the tap', () => {
  beforeEach(() => unload())

  it('a sent one ends on the first page whose newest prompt is the text', async () => {
    await sent('continue')
    await land([prompt('p1', 'other'), prompt('p2', 'continue'), interrupted])
    expect(pending()).toEqual([])
  })

  it('otherwise that page is its baseline, and its session id its own', async () => {
    await sent('continue')
    await land([prompt('p1', 'continue'), prompt('p2', 'other'), interrupted])
    expect(first()).toMatchObject({ after: 'i1', sessionId: 's1', missing: 0 })
  })

  it('an unknown one never ends on the first page', async () => {
    tap('continue')
    await fail(new RpcError('rpc_timeout', null))
    await land([prompt('p1', 'continue')])
    expect(first().after).toBe('p1')
  })

  it('a page during sending sets no baseline; no answer makes it the baseline', async () => {
    tap('continue')
    await land([prompt('p1', 'continue')])
    expect(first().after).toBeUndefined()
    await fail(new RpcError('rpc_timeout', null))
    expect(first()).toMatchObject({ after: 'p1', state: { kind: 'unknown' } })
  })
})

describe('a sent message claude no longer has', () => {
  it('ends after two pages without item or queue text, once seen queued', async () => {
    await sent('fix it')
    await land([], ['fix it'])
    await land([])
    expect(kinds()).toEqual(['sent'])
    await land([])
    expect(pending()).toEqual([])
  })

  it('a page with the text in the queue again starts the count again', async () => {
    await sent('fix it')
    await land([], ['fix it'])
    await land([])
    await land([], ['fix it'])
    await land([])
    expect(kinds()).toEqual(['sent'])
  })

  it('counts from a changed session id too', async () => {
    await sent('fix it')
    await land([], [], 's2')
    await land([], [], 's2')
    expect(pending()).toEqual([])
  })

  it('is never dropped when it was not seen queued in the same session', async () => {
    await sent('fix it')
    await land([])
    await land([])
    await land([])
    expect(kinds()).toEqual(['sent'])
  })

  it('two sends after one page keep an older queued message: the look after ok counts nothing', async () => {
    await sent('one')
    await land([], ['one'])
    await land([])
    await sent('two')
    await sent('three')
    expect(texts()).toEqual(['one', 'two', 'three'])
  })

  it('Show more ends nothing', async () => {
    unload()
    await land([interrupted], [], 's1', 'c1')
    await sent('fix it')
    await land([interrupted], ['fix it'], 's1', 'c1')
    await land([interrupted], [], 's1', 'c1')
    useChatStore.getState().showMore(KEY)
    pulls.at(-1)?.resolve({ sessionId: 's1', items: [], earlier: null, gap: false })
    await settle()
    expect(useChatStore.getState().entries[KEY]?.earlier).toBeNull()
    expect(first().missing).toBe(1)
  })

  it('a later item ends an earlier sent one that left the queue', async () => {
    await sent('one')
    await sent('two')
    await land([prompt('p1', 'two')])
    expect(pending()).toEqual([])
  })

  it('a later item leaves an earlier one that is still queued', async () => {
    await sent('one')
    await sent('two')
    await land([prompt('p1', 'two')], ['one'])
    expect(texts()).toEqual(['one'])
  })
})

describe('Try again', () => {
  it('moves the message to the end, takes working and the baseline again, one request', async () => {
    tap('one')
    await refuse()
    tap('two')
    await refuse()
    status('Idle')
    await land([prompt('p9', 'other')])
    void store().retry(T, first().id, client)
    expect(pending().at(-1)).toMatchObject({
      text: 'one',
      working: false,
      after: 'p9',
      state: { kind: 'sending' }
    })
    expect(sends).toHaveLength(3)
  })

  it.each<[string, () => unknown]>([
    ['another message is sending', () => tap('other')],
    ['not connected', () => useConnectionStore.setState({ state: 'connecting' })],
    ['claude waits for an answer', () => status('NeedsPermission')]
  ])('does nothing while %s', async (_when, arrange) => {
    tap('one')
    await refuse()
    arrange()
    const requests = sends.length
    void store().retry(T, first().id, client)
    expect([sends.length, first().state.kind]).toEqual([requests, 'refused'])
  })

  it.each<[string, () => Promise<void>]>([
    ['one left in the box', () => refuse('send_left_in_box')],
    ['one with no answer', () => fail(new RpcError('rpc_timeout', null))],
    ['a sent one', () => ok()]
  ])('is not for %s', async (_what, answer) => {
    tap('one')
    await answer()
    void store().retry(T, first().id, client)
    expect(sends).toHaveLength(1)
    expect(canRetry(first().state)).toBe(false)
  })
})

describe('taking a message back', () => {
  it('puts a refused text before the box text, with one space', async () => {
    tap('one')
    await refuse('send_left_in_box')
    store().setText(T, 'two')
    store().takeBack(T, first().id)
    expect([box(), pending().length]).toEqual(['one two', 0])
  })

  it('takes an unknown one back into an empty box', async () => {
    tap('one')
    await fail(new RpcError('rpc_timeout', null))
    store().takeBack(T, first().id)
    expect([box(), pending().length]).toEqual(['one', 0])
  })

  it('leaves an unknown one whose text is queued', async () => {
    tap('one')
    await fail(new RpcError('rpc_timeout', null))
    await land([], ['one'])
    store().takeBack(T, first().id)
    expect([box(), kinds()]).toEqual(['', ['unknown']])
  })

  it.each(['sending', 'sent'])('leaves a %s one', async (kind) => {
    tap('one')
    if (kind === 'sent') await ok()
    store().takeBack(T, first().id)
    expect([box(), kinds()]).toEqual(['', [kind]])
  })
})

describe('a snapshot without the terminal', () => {
  it('drops the entry, and a late answer does nothing', async () => {
    tap('fix it')
    emit({ type: 'state.snapshot', sessions: [] })
    await ok()
    expect(store().entries[T]).toBeUndefined()
  })
})

// claude writes a queued text trimmed; a phone keyboard leaves a space at the end.
describe('a text with outer spaces is the one claude holds trimmed', () => {
  it('it counts as queued, and unanswered it cannot be taken back', async () => {
    tap('fix it ')
    await fail(new RpcError('rpc_timeout', null))
    await land([], ['fix it'])
    expect(first().seenQueued).toBe(true)
    store().takeBack(T, first().id)
    expect([texts(), box()]).toEqual([['fix it '], ''])
  })

  it('the item of a later message does not end it while it is queued', async () => {
    await sent('first ')
    await sent('second')
    await land([prompt('p1', 'second')], ['first'])
    expect(texts()).toEqual(['first '])
  })
})

it('an unanswered message stays however many pages no longer have it queued', async () => {
  tap('fix it')
  await fail(new RpcError('rpc_timeout', null))
  await land([], ['fix it'])
  for (let i = 0; i < 3; i++) await land([])
  expect(kinds()).toEqual(['unknown'])
})
