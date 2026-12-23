// Wires the connection to the Chat views (spec "Phone", "Asking for the newest page"; M1). Each
// ask goes through `useChatStore.ask`, which pulls in Chat mode and only marks the view `stale` in
// Terminal mode:
//   - `chat.changed { terminalId }` → the open `live:<terminalId>` view (other terminals ignored);
//   - the board: after a change, a card with this view's `terminalId` whose session id is not the
//     held one (`/clear`; any card counts, so the two-card moment of E1 asks too). The binding
//     never asks twice for one session id, and the held id counts as seen (Ruling D): one `/clear`
//     costs one extra pull, in any frame order, even when the new session's answer lands before
//     the old card's `session.removed`. Nothing held yet → no ask (the open pull is in flight);
//     once an answer is held, the rule runs again, so a `/clear` that raced that pull still asks;
//   - reconnect: the connection store turning `connected` (the client never hands `welcome` to
//     `onFrame`) asks every open view.
// "Left" (M1): a board change while connected after which no card has this view's terminal, where
// one was there (or a session was held). While left, `chat.changed` and reconnect ask nothing and a
// pending `stale` is dropped (`markLeft`); a card for the terminal coming back ends it, and the
// session-id rule decides. The board emptied on `connecting` is no delta: it never starts "left".
// Each newest page a live view lands also goes to its message box (`useChatInputStore.pageLanded`).
// The board is read from its store, not from the frames, so the order of `bindBoard` and
// `bindChat` does not matter.
import type { Client } from '../connection/client'
import { useConnectionStore } from '../connection/state'
import { useBoardStore } from '../screens/boardStore'
import { useChatInputStore } from './chatInputStore'
import { useChatStore, type ChatEntry } from './chatStore'

const LIVE = 'live:'

const hasCard = (terminalId: string): boolean =>
  Object.values(useBoardStore.getState().sessions).some((c) => c.terminalId === terminalId)

export function bindChat(client: Pick<Client, 'onFrame'>): () => void {
  /** Per open live view: the session ids already asked for, or held. */
  const asked = new Map<string, Set<string>>()
  /** Per open live view: whether a card for its terminal was on the board at the last look. */
  const present = new Map<string, boolean>()
  const left = new Set<string>()

  const ask = (key: string): void => {
    if (!left.has(key)) useChatStore.getState().ask(key)
  }

  function checkSession(key: string, entry: ChatEntry): void {
    if (entry.target.kind !== 'live' || entry.sessionId === null) return
    const { terminalId } = entry.target
    const seen = asked.get(key) ?? new Set<string>()
    asked.set(key, seen)
    seen.add(entry.sessionId)
    let fresh = false
    for (const card of Object.values(useBoardStore.getState().sessions)) {
      if (card.terminalId !== terminalId || seen.has(card.id)) continue
      seen.add(card.id)
      fresh = true
    }
    if (fresh) ask(key)
  }

  function checkLeft(key: string, entry: ChatEntry): void {
    if (entry.target.kind !== 'live') return
    const now = hasCard(entry.target.terminalId)
    const was = present.get(key) ?? entry.sessionId !== null
    present.set(key, now)
    if (now) left.delete(key)
    else if (was && !left.has(key)) {
      left.add(key)
      useChatStore.getState().markLeft(key)
    }
  }

  const offFrame = client.onFrame((frame) => {
    if (frame.type !== 'chat.changed') return
    const key = LIVE + frame.terminalId
    if (useChatStore.getState().entries[key] !== undefined) ask(key)
  })

  const offBoard = useBoardStore.subscribe((s, prev) => {
    if (s.sessions === prev.sessions) return
    const connected = useConnectionStore.getState().state === 'connected'
    for (const [key, entry] of Object.entries(useChatStore.getState().entries)) {
      if (connected) checkLeft(key, entry)
      checkSession(key, entry)
    }
  })

  function handLanded(entry: ChatEntry, before: ChatEntry | undefined): void {
    if (entry.target.kind !== 'live' || entry.sessionId === null) return
    if (entry.landed === (before?.landed ?? 0)) return
    const { items, sessionId, queued = [] } = entry
    useChatInputStore.getState().pageLanded(entry.target.terminalId, { items, queued, sessionId })
  }

  const offChat = useChatStore.subscribe((s, prev) => {
    for (const key of asked.keys()) if (s.entries[key] === undefined) asked.delete(key)
    for (const key of present.keys()) if (s.entries[key] === undefined) present.delete(key)
    for (const key of left) if (s.entries[key] === undefined) left.delete(key)
    for (const [key, entry] of Object.entries(s.entries)) {
      if (entry.target.kind === 'live' && !present.has(key))
        present.set(key, hasCard(entry.target.terminalId))
      if (entry.sessionId !== prev.entries[key]?.sessionId) checkSession(key, entry)
      handLanded(entry, prev.entries[key])
    }
  })

  let previous = useConnectionStore.getState().state
  const offState = useConnectionStore.subscribe((s) => {
    const welcomed = s.state === 'connected' && previous !== 'connected'
    previous = s.state
    if (!welcomed) return
    for (const key of Object.keys(useChatStore.getState().entries)) ask(key)
  })

  return () => {
    offFrame()
    offBoard()
    offChat()
    offState()
  }
}
