// The last `chat.activity` (spec 2026-12-23 "Phone", ADR 0007): how long main has seen nothing new
// on the viewed Working terminal. A frame proves something for `CHAT_ACTIVITY_STALE_MS`, and
// nothing once the connection is gone.
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { CHAT_ACTIVITY_STALE_MS } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { useConnectionStore } from '../connection/state'

interface Activity {
  terminalId: string
  quietMs: number | null
  /** When the frame came. */
  at: number
}

interface ActivityStore {
  last: Activity | null
}

export const useActivityStore = create<ActivityStore>(() => ({ last: null }))

export function bindActivity(client: Pick<Client, 'onFrame'>): () => void {
  const offFrame = client.onFrame((frame) => {
    if (frame.type !== 'chat.activity') return
    const { terminalId, quietMs } = frame
    useActivityStore.setState({ last: { terminalId, quietMs, at: Date.now() } })
  })
  const offState = useConnectionStore.subscribe((s) => {
    if (s.state !== 'connected' && useActivityStore.getState().last !== null)
      useActivityStore.setState({ last: null })
  })
  return () => {
    offFrame()
    offState()
  }
}

/** The terminal's activity; re-renders when it turns stale. */
export function useActivity(terminalId: string): { quietMs: number | null; fresh: boolean } {
  const last = useActivityStore((s) => (s.last?.terminalId === terminalId ? s.last : null))
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (last === null) return undefined
    const staleAt = last.at + CHAT_ACTIVITY_STALE_MS
    // A timer may fire a moment early: the frame is stale all the same.
    const timer = setTimeout(
      () => setNow(Math.max(Date.now(), staleAt)),
      Math.max(0, staleAt - Date.now())
    )
    return () => clearTimeout(timer)
  }, [last])
  const fresh = last !== null && now - last.at < CHAT_ACTIVITY_STALE_MS
  return { quietMs: fresh ? last.quietMs : null, fresh }
}
