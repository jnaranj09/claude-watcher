// The phone's Chat message box (spec 2026-12-23 "Phone", machine M1): per terminal, the typed text
// and the messages sent from it that the conversation does not show yet. In memory only, outside the
// screen, so an answer lands after the screen left. A tap moves the text from the box into a pending
// message; one request runs at a time and nothing is sent again by itself. Only a snapshot without
// the terminal drops an entry. The texts are SENSITIVE: never log them.
import { create } from 'zustand'
import type { ChatItem } from '@shared/remote/chat'
import { SendTextSchema } from '@shared/schemas/send'
import type { Client } from '../connection/client'
import { RpcError, type RpcFailureCode } from '../connection/rpc'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { chatKey, useChatStore, type ChatEntry } from './chatStore'
import { isQueued } from './queuedText'

export type PendingState =
  | { kind: 'sending' }
  | { kind: 'sent' }
  | { kind: 'refused'; code: RpcFailureCode }
  /** No answer: the desktop may or may not have the message. */
  | { kind: 'unknown' }

export interface PendingMessage {
  /** Names the bubble on the phone; never sent. */
  id: number
  text: string
  /** The card was Working at the tap. */
  working: boolean
  /** The baseline (see `baselineOf`): only items newer than it can be this message. Undefined while
   *  no page has landed. */
  after: string | null | undefined
  state: PendingState
  /** The conversation's id at the tap; null while no page has landed. */
  sessionId: string | null
  /** The text was in a landed page's `queued`. */
  seenQueued: boolean
  /** Landed newest pages in a row with neither the message's item nor its text in `queued`. */
  missing: number
}

export interface InputEntry {
  text: string
  pending: PendingMessage[]
  /** Item ids that already ended a message, so that one item never ends two. */
  claimed: string[]
}

export interface LandedPage {
  items: readonly ChatItem[]
  queued: readonly string[]
  sessionId: string
}

interface ChatInputStore {
  entries: Record<string, InputEntry>
  /** An edit: line breaks become spaces. */
  setText(terminalId: string, text: string): void
  /** Does nothing for a text `SendTextSchema` refuses, or while no send may start. */
  send(terminalId: string, client: Pick<Client, 'request'>): Promise<void>
  /** Sends a refused message again, on the owner's tap only. */
  retry(terminalId: string, id: number, client: Pick<Client, 'request'>): Promise<void>
  /** Puts a refused or unanswered message's text back into the box. */
  takeBack(terminalId: string, id: number): void
  /** A newest page landed from main: messages end on their items, or count a miss. */
  pageLanded(terminalId: string, page: LandedPage): void
  /** The terminals of a `state.snapshot`: every other entry is dropped. */
  snapshot(terminalIds: readonly string[]): void
}

/** After this many landed pages without it, claude no longer has a sent message. */
const MISSES_END = 2

const NEW_ENTRY: InputEntry = { text: '', pending: [], claimed: [] }

let lastId = 0

/** A message that may still be in the box of claude's terminal is never sent twice. */
export function canRetry(state: PendingState): boolean {
  return state.kind === 'refused' && state.code !== 'send_left_in_box'
}

const liveChat = (terminalId: string): ChatEntry | undefined =>
  useChatStore.getState().entries[chatKey({ kind: 'live', terminalId })]

/** The conversation as last loaded; undefined while no page has landed. */
function heldPage(terminalId: string): LandedPage | undefined {
  const chat = liveChat(terminalId)
  if (chat === undefined || chat.sessionId === null) return undefined
  return { items: chat.items, queued: chat.queued ?? [], sessionId: chat.sessionId }
}

const cardStatus = (terminalId: string): string | undefined =>
  selectByTerminal(useBoardStore.getState().sessions, terminalId)?.status

function maySend(terminalId: string, entry: InputEntry): boolean {
  if (useConnectionStore.getState().state !== 'connected') return false
  if (cardStatus(terminalId) === 'NeedsPermission') return false
  return !entry.pending.some((m) => m.state.kind === 'sending')
}

/** The id of the newest item that is not a `tools` one (a `tools` item takes the id of its newest
 *  call, so it changes while claude works, and an id no longer held would count older items as
 *  newer), or null for an empty conversation. */
const baselineOf = (items: readonly ChatItem[]): string | null =>
  items.findLast((i) => i.kind !== 'tools')?.id ?? null

/** What a send notes about the conversation and the card at the moment of the tap. */
function atTap(terminalId: string): Omit<PendingMessage, 'id' | 'text'> {
  const page = heldPage(terminalId)
  return {
    working: cardStatus(terminalId) === 'Working',
    after: page === undefined ? undefined : baselineOf(page.items),
    state: { kind: 'sending' },
    sessionId: page?.sessionId ?? null,
    seenQueued: false,
    missing: 0
  }
}

const collapsed = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The item can be the sent message: a prompt with `text`, or, for a slash command, the command
 *  item, which has the name (`/review`) without the argument. */
function isSent(item: ChatItem, text: string): boolean {
  const sent = collapsed(text)
  if (item.kind === 'prompt') return collapsed(item.text) === sent
  return item.kind === 'command' && item.name === sent.split(' ')[0]
}

/** The item that ends the message, among those no other message took. With no baseline only the
 *  newest prompt or command of a first page counts, and only for a message main said ok to: an
 *  unanswered one must not end on an item that may be older than its tap. An `after` no longer held
 *  means all items are newer. */
function itemFor(
  message: PendingMessage,
  items: readonly ChatItem[],
  claimed: ReadonlySet<string>
): ChatItem | undefined {
  const free = (i: ChatItem): boolean => isSent(i, message.text) && !claimed.has(i.id)
  if (message.after !== undefined) {
    return items.slice(items.findIndex((i) => i.id === message.after) + 1).find(free)
  }
  if (message.state.kind !== 'sent') return undefined
  const newest = items.findLast((i) => i.kind === 'prompt' || i.kind === 'command')
  return newest !== undefined && free(newest) ? newest : undefined
}

/** The first page a message with no baseline sees becomes its baseline and names its session. */
function placed(message: PendingMessage, page: LandedPage): PendingMessage {
  const sessionId = message.sessionId ?? page.sessionId
  const open = message.state.kind === 'sent' || message.state.kind === 'unknown'
  const after = open && message.after === undefined ? baselineOf(page.items) : message.after
  return { ...message, sessionId, after }
}

/** Ends what the page's items end: the `sent` messages take theirs first, then the unanswered ones,
 *  and a later message's item also ends every earlier `sent` one that claude no longer queues. */
function endShown(entry: InputEntry, page: LandedPage): InputEntry {
  const claimed = new Set(entry.claimed)
  const ended = new Set<number>()
  const inOrder = (kind: PendingState['kind']): PendingMessage[] =>
    entry.pending.filter((m) => m.state.kind === kind)
  for (const message of [...inOrder('sent'), ...inOrder('unknown')]) {
    const item = itemFor(message, page.items, claimed)
    if (item === undefined) continue
    claimed.add(item.id)
    ended.add(message.id)
  }
  const lastShown = entry.pending.findLastIndex((m) => ended.has(m.id))
  const passed = (m: PendingMessage, index: number): boolean =>
    index < lastShown && m.state.kind === 'sent' && !isQueued(page.queued, m.text)
  const pending = entry.pending
    .filter((m, index) => !ended.has(m.id) && !passed(m, index))
    .map((m) => placed(m, page))
  return { text: entry.text, pending, claimed: pending.length === 0 ? [] : [...claimed] }
}

/** One landed page's look at a message that stayed: null when claude no longer has it. A miss
 *  counts once the message was seen queued, or the conversation is another one. */
function counted(message: PendingMessage, page: LandedPage): PendingMessage | null {
  if (message.state.kind === 'refused') return message
  if (isQueued(page.queued, message.text)) return { ...message, seenQueued: true, missing: 0 }
  const gone = message.seenQueued || message.sessionId !== page.sessionId
  if (message.state.kind !== 'sent' || !gone) return message
  const missing = message.missing + 1
  return missing < MISSES_END ? { ...message, missing } : null
}

function failedState(error: unknown): PendingState {
  if (!(error instanceof RpcError)) return { kind: 'unknown' }
  const noAnswer = error.code === 'rpc_timeout' || error.code === 'not_connected'
  return noAnswer ? { kind: 'unknown' } : { kind: 'refused', code: error.code }
}

export const useChatInputStore = create<ChatInputStore>((set, get) => {
  const put = (terminalId: string, entry: InputEntry): void =>
    set((s) => ({ entries: { ...s.entries, [terminalId]: entry } }))

  /** The one request of a `sending` message. A dropped entry takes no answer. */
  async function request(
    terminalId: string,
    { id, text }: PendingMessage,
    client: Pick<Client, 'request'>
  ): Promise<void> {
    let state: PendingState = { kind: 'sent' }
    try {
      await client.request('chat.send', { body: { terminalId, text } })
    } catch (error) {
      state = failedState(error)
    }
    const entry = get().entries[terminalId]
    if (entry === undefined || !entry.pending.some((m) => m.id === id)) return
    const pending = entry.pending.map((m) => (m.id === id ? { ...m, state } : m))
    const answered = { ...entry, pending }
    // The conversation may have the message already. This look counts no miss.
    const page = state.kind === 'refused' ? undefined : heldPage(terminalId)
    put(terminalId, page === undefined ? answered : endShown(answered, page))
  }

  return {
    entries: {},
    setText: (terminalId, typed) => {
      const entry = get().entries[terminalId] ?? NEW_ENTRY
      const text = typed.replace(/\r\n|\r|\n/g, ' ')
      if (text !== entry.text) put(terminalId, { ...entry, text })
    },
    send: async (terminalId, client) => {
      const entry = get().entries[terminalId]
      if (entry === undefined || !maySend(terminalId, entry)) return
      const { text } = entry
      if (!SendTextSchema.safeParse(text).success) return
      const message = { id: ++lastId, text, ...atTap(terminalId) }
      put(terminalId, { ...entry, text: '', pending: [...entry.pending, message] })
      await request(terminalId, message, client)
    },
    retry: async (terminalId, id, client) => {
      const entry = get().entries[terminalId]
      const held = entry?.pending.find((m) => m.id === id)
      if (entry === undefined || held === undefined) return
      if (!canRetry(held.state) || !maySend(terminalId, entry)) return
      const message = { ...held, ...atTap(terminalId) }
      const others = entry.pending.filter((m) => m.id !== id)
      put(terminalId, { ...entry, pending: [...others, message] })
      await request(terminalId, message, client)
    },
    takeBack: (terminalId, id) => {
      const entry = get().entries[terminalId]
      const message = entry?.pending.find((m) => m.id === id)
      if (entry === undefined || message === undefined) return
      const { kind } = message.state
      const queued = liveChat(terminalId)?.queued ?? []
      if (kind !== 'refused' && (kind !== 'unknown' || isQueued(queued, message.text))) return
      const pending = entry.pending.filter((m) => m.id !== id)
      put(terminalId, {
        text: [message.text, entry.text].filter((t) => t !== '').join(' '),
        pending,
        claimed: pending.length === 0 ? [] : entry.claimed
      })
    },
    pageLanded: (terminalId, page) => {
      const entry = get().entries[terminalId]
      if (entry === undefined || entry.pending.length === 0) return
      const shown = endShown(entry, page)
      const pending = shown.pending.flatMap((m) => counted(m, page) ?? [])
      put(terminalId, { ...shown, pending, claimed: pending.length === 0 ? [] : shown.claimed })
    },
    snapshot: (terminalIds) =>
      set((s) => {
        const kept = Object.entries(s.entries).filter(([id]) => terminalIds.includes(id))
        if (kept.length === Object.keys(s.entries).length) return s
        return { entries: Object.fromEntries(kept) }
      })
  }
})
