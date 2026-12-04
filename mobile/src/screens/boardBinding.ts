// Wires the connection to the board store and the offers store: frames feed them, and both lists
// are emptied whenever a socket starts connecting (a stale list is never shown as live). Alerts are
// not replayed here: after a reconnect the snapshot shows the Needs you sessions, and the desktop
// sends the offers again right after `welcome`.
import type { Client } from '../connection/client'
import { useConnectionStore } from '../connection/state'
import { useBoardStore } from './boardStore'
import { applyOffers, clearOffers } from './offersStore'

export function bindBoard(client: Pick<Client, 'onFrame'>): () => void {
  const offFrame = client.onFrame((frame) => {
    if (frame.type === 'state.snapshot') useBoardStore.getState().applySnapshot(frame.sessions)
    else if (frame.type === 'state.delta') useBoardStore.getState().applyDelta(frame.delta)
    else if (frame.type === 'files.offers') applyOffers(frame.offers)
  })
  let previous = useConnectionStore.getState().state
  const offState = useConnectionStore.subscribe((s) => {
    if (s.state === 'connecting' && previous !== 'connecting') {
      useBoardStore.getState().clear()
      clearOffers()
    }
    previous = s.state
  })
  return () => {
    offFrame()
    offState()
  }
}
