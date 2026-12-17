// Wires the connection to the Chat views (spec "Phone", "Asking for the newest page"; M1). Each
// ask goes through `useChatStore.ask`, which pulls in Chat mode and only marks the view `stale` in
// Terminal mode:
//   - `chat.changed { terminalId }` → the open `live:<terminalId>` view (other terminals ignored);
//   - the board: after a change, a card with this view's `terminalId` whose session id is not the
//     held one (`/clear`; any card counts, so the two-card moment of E1 asks too). The binding
//     never asks twice for one session id (Ruling D): `/clear`'s second frame, in either order,
//     changes nothing. Nothing held yet → no ask (the open pull is in flight); once an answer is
//     held, the rule runs again, so a `/clear` that raced that pull still asks;
//   - reconnect: the connection store turning `connected` (the client never hands `welcome` to
//     `onFrame`) asks every open view.
// The board is read from its store, not from the frames, so the order of `bindBoard` and
// `bindChat` does not matter.
import type { Client } from '../connection/client'
import { useConnectionStore } from '../connection/state'
import { useBoardStore } from '../screens/boardStore'
import { useChatStore, type ChatEntry } from './chatStore'

const LIVE = 'live:'

export function bindChat(client: Pick<Client, 'onFrame'>): () => void {
  /** Per open live view: the session ids already asked for. */
  const asked = new Map<string, Set<string>>()

  function checkSession(key: string, entry: ChatEntry): void {
    if (entry.target.kind !== 'live' || entry.sessionId === null) return
    const { terminalId } = entry.target
    const seen = asked.get(key) ?? new Set<string>()
    asked.set(key, seen)
    let fresh = false
    for (const card of Object.values(useBoardStore.getState().sessions)) {
      if (card.terminalId !== terminalId || card.id === entry.sessionId || seen.has(card.id))
        continue
      seen.add(card.id)
      fresh = true
    }
    if (fresh) useChatStore.getState().ask(key)
  }

  const checkAll = (): void => {
    for (const [key, entry] of Object.entries(useChatStore.getState().entries))
      checkSession(key, entry)
  }

  const offFrame = client.onFrame((frame) => {
    if (frame.type !== 'chat.changed') return
    const key = LIVE + frame.terminalId
    if (useChatStore.getState().entries[key] !== undefined) useChatStore.getState().ask(key)
  })

  const offBoard = useBoardStore.subscribe((s, prev) => {
    if (s.sessions !== prev.sessions) checkAll()
  })

  const offChat = useChatStore.subscribe((s, prev) => {
    for (const key of asked.keys()) if (s.entries[key] === undefined) asked.delete(key)
    for (const [key, entry] of Object.entries(s.entries))
      if (entry.sessionId !== prev.entries[key]?.sessionId) checkSession(key, entry)
  })

  let previous = useConnectionStore.getState().state
  const offState = useConnectionStore.subscribe((s) => {
    const welcomed = s.state === 'connected' && previous !== 'connected'
    previous = s.state
    if (!welcomed) return
    for (const key of Object.keys(useChatStore.getState().entries))
      useChatStore.getState().ask(key)
  })

  return () => {
    offFrame()
    offBoard()
    offChat()
    offState()
  }
}
