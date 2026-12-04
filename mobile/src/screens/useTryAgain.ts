// `Try again` (device pass D4): a short busy spinner while it tries, then the banner shows the new
// `Last tried <time>` (the client stamps it). The spinner is a fixed short wait: the retry itself
// shows its result as a state change.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Client } from '../connection/client'

export const TRY_AGAIN_BUSY_MS = 1500

export function useTryAgain(client: Pick<Client, 'retry'>): {
  busy: boolean
  tryAgain: () => void
} {
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )
  const tryAgain = useCallback(() => {
    client.retry()
    setBusy(true)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => setBusy(false), TRY_AGAIN_BUSY_MS)
  }, [client])
  return { busy, tryAgain }
}
