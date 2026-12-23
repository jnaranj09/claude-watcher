// Wires the connection to the board, offers and tags stores (and the Past change counter): frames
// feed them, and the three lists are emptied whenever a socket starts connecting (a stale list is
// never shown as live). A `state.snapshot` also drops the Chat message boxes of the terminals it
// does not hold; an emptied board drops none. Alerts are not replayed here: after a reconnect the
// snapshot shows the Needs you sessions, and the desktop sends the offers again right after
// `welcome`.
import { useChatInputStore } from '../chat/chatInputStore'
import type { Client } from '../connection/client'
import { useConnectionStore } from '../connection/state'
import { useBoardStore } from './boardStore'
import { applyOffers, clearOffers } from './offersStore'
import { usePastStore } from './pastStore'
import { useTagsStore } from './tagsStore'

export function bindBoard(client: Pick<Client, 'onFrame'>): () => void {
  const offFrame = client.onFrame((frame) => {
    if (frame.type === 'state.snapshot') {
      useBoardStore.getState().applySnapshot(frame.sessions)
      useChatInputStore.getState().snapshot(frame.sessions.map((s) => s.terminalId))
    } else if (frame.type === 'state.delta') useBoardStore.getState().applyDelta(frame.delta)
    else if (frame.type === 'files.offers') applyOffers(frame.offers)
    else if (frame.type === 'tags') useTagsStore.getState().apply(frame.tags)
    else if (frame.type === 'past.changed') usePastStore.getState().bump()
  })
  let previous = useConnectionStore.getState().state
  const offState = useConnectionStore.subscribe((s) => {
    if (s.state === 'connecting' && previous !== 'connecting') {
      useBoardStore.getState().clear()
      clearOffers()
      useTagsStore.getState().clear()
    }
    previous = s.state
  })
  return () => {
    offFrame()
    offState()
  }
}
