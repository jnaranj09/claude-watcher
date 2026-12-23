// The phone's Chat message box (spec 2026-12-22 "Phone", machine M1): per terminal, the typed text
// and where its Send stands. In memory only, outside the screen, so an answer lands after the screen
// left. The box is emptied only by an `ok`, and only while it still holds the sent text (I5); one
// request runs at a time and nothing is sent again by itself. Only a snapshot without the terminal
// drops an entry. The text is SENSITIVE: never log it.
import { create } from 'zustand'
import type { ChatItem } from '@shared/remote/chat'
import { SendTextSchema } from '@shared/schemas/send'
import type { Client } from '../connection/client'
import { RpcError, type RpcFailureCode } from '../connection/rpc'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { chatKey, useChatStore, type ChatEntry } from './chatStore'

export type InputPhase =
  | { kind: 'idle' }
  | { kind: 'sending'; text: string }
  /** `working`: the card was Working at the tap. `after`: the baseline, see `baseline`; only items
   *  newer than it can be the sent message. */
  | { kind: 'sent'; text: string; working: boolean; after: string | null | undefined }
  | { kind: 'refused'; code: RpcFailureCode }
  /** No answer: the desktop may or may not have the message. */
  | { kind: 'unknown' }

export interface InputEntry {
  text: string
  phase: InputPhase
}

interface ChatInputStore {
  entries: Record<string, InputEntry>
  /** An edit: line breaks become spaces; it ends `sent`, `refused` and `unknown`. */
  setText(terminalId: string, text: string): void
  /** Does nothing while sending, or for a text `SendTextSchema` refuses. */
  send(terminalId: string, client: Pick<Client, 'request'>): Promise<void>
  /** The conversation's items: `sent` ends once the message shows in them. */
  itemsChanged(terminalId: string, items: readonly ChatItem[]): void
  /** The terminals of a `state.snapshot`: every other entry is dropped. */
  snapshot(terminalIds: readonly string[]): void
}

const NEW_ENTRY: InputEntry = { text: '', phase: { kind: 'idle' } }

const liveChat = (terminalId: string): ChatEntry | undefined =>
  useChatStore.getState().entries[chatKey({ kind: 'live', terminalId })]

const liveItems = (terminalId: string): readonly ChatItem[] => liveChat(terminalId)?.items ?? []

/** The id of the newest item that is not a `tools` one (a `tools` item takes the id of its newest
 *  call, so it changes while claude works, and an id no longer held would count older items as
 *  newer), or null for an empty conversation. Undefined while no page has landed: the history is
 *  unknown, so the first page sets the baseline and only later items can end `sent`. */
function baseline(terminalId: string): string | null | undefined {
  const chat = liveChat(terminalId)
  if (chat === undefined || chat.sessionId === null) return undefined
  return chat.items.findLast((i) => i.kind !== 'tools')?.id ?? null
}

const collapsed = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** An item newer than `after` is the sent message: a prompt with `text`, or, for a slash command,
 *  the command item, which has the name (`/review`) without the argument. An `after` no longer held
 *  means all are newer. */
function shows(items: readonly ChatItem[], text: string, after: string | null): boolean {
  const sent = collapsed(text)
  const [name] = sent.split(' ')
  return items
    .slice(items.findIndex((i) => i.id === after) + 1)
    .some((i) =>
      i.kind === 'prompt' ? collapsed(i.text) === sent : i.kind === 'command' && i.name === name
    )
}

function failedPhase(error: unknown): InputPhase {
  if (!(error instanceof RpcError)) return { kind: 'unknown' }
  const noAnswer = error.code === 'rpc_timeout' || error.code === 'not_connected'
  return noAnswer ? { kind: 'unknown' } : { kind: 'refused', code: error.code }
}

export const useChatInputStore = create<ChatInputStore>((set, get) => {
  const put = (terminalId: string, entry: InputEntry): void =>
    set((s) => ({ entries: { ...s.entries, [terminalId]: entry } }))

  return {
    entries: {},
    setText: (terminalId, typed) => {
      const entry = get().entries[terminalId] ?? NEW_ENTRY
      const text = typed.replace(/\r\n|\r|\n/g, ' ')
      if (text === entry.text) return
      const phase: InputPhase = entry.phase.kind === 'sending' ? entry.phase : { kind: 'idle' }
      put(terminalId, { text, phase })
    },
    send: async (terminalId, client) => {
      const entry = get().entries[terminalId]
      if (entry === undefined || entry.phase.kind === 'sending') return
      const { text } = entry
      if (!SendTextSchema.safeParse(text).success) return
      const sending: InputPhase = { kind: 'sending', text }
      const working =
        selectByTerminal(useBoardStore.getState().sessions, terminalId)?.status === 'Working'
      const after = baseline(terminalId)
      put(terminalId, { text, phase: sending })

      // The entry while it still waits for THIS request: a dropped one takes no answer.
      const waiting = (): InputEntry | undefined => {
        const held = get().entries[terminalId]
        return held?.phase === sending ? held : undefined
      }
      try {
        await client.request('chat.send', { body: { terminalId, text } })
      } catch (error) {
        const held = waiting()
        if (held !== undefined) put(terminalId, { ...held, phase: failedPhase(error) })
        return
      }
      const held = waiting()
      if (held === undefined) return
      put(terminalId, {
        text: held.text === text ? '' : held.text,
        // Nothing loaded at the tap: a page that landed while sending is the baseline.
        phase: {
          kind: 'sent',
          text,
          working,
          after: after === undefined ? baseline(terminalId) : after
        }
      })
      // The conversation may have the message already.
      get().itemsChanged(terminalId, liveItems(terminalId))
    },
    itemsChanged: (terminalId, items) => {
      const entry = get().entries[terminalId]
      if (entry?.phase.kind !== 'sent') return
      const { after } = entry.phase
      if (after === undefined) {
        put(terminalId, { ...entry, phase: { ...entry.phase, after: baseline(terminalId) } })
      } else if (shows(items, entry.phase.text, after))
        put(terminalId, { ...entry, phase: { kind: 'idle' } })
    },
    snapshot: (terminalIds) =>
      set((s) => {
        const kept = Object.entries(s.entries).filter(([id]) => terminalIds.includes(id))
        if (kept.length === Object.keys(s.entries).length) return s
        return { entries: Object.fromEntries(kept) }
      })
  }
})
