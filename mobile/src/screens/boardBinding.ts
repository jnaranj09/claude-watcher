// Wires the connection to the board store: frames feed it, and it is emptied whenever a socket
// starts connecting (a stale list is never shown as live). Alerts are not replayed here: after a
// reconnect the snapshot shows the Needs you sessions.
import type { Client } from '../connection/client'
import { useConnectionStore } from '../connection/state'
import { useBoardStore } from './boardStore'

export function bindBoard(client: Pick<Client, 'onFrame'>): () => void {
  const offFrame = client.onFrame((frame) => {
    if (frame.type === 'state.snapshot') useBoardStore.getState().applySnapshot(frame.sessions)
    else if (frame.type === 'state.delta') useBoardStore.getState().applyDelta(frame.delta)
  })
  let previous = useConnectionStore.getState().state
  const offState = useConnectionStore.subscribe((s) => {
    if (s.state === 'connecting' && previous !== 'connecting') useBoardStore.getState().clear()
    previous = s.state
  })
  return () => {
    offFrame()
    offState()
  }
}
