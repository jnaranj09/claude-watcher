// The phone remote's state (spec 2026-11-25 §5) — main's view of the Tailscale server and the one
// paired device. Asked once on mount, then followed through the push (`CH.remoteState`). Null until
// the first answer arrives: a caller draws nothing for "don't know yet". Same shape as
// `useServerHealth`; a missing `window.remote` (a unit test that does not stub it) is "no answer".
import { useEffect, useState } from 'react'
import type { RemoteState } from '../../../shared/ipc/contract'

export function useRemoteState(): RemoteState | null {
  const [state, setState] = useState<RemoteState | null>(null)
  useEffect(() => {
    if (typeof window.remote !== 'object') return
    let alive = true
    // Subscribe FIRST, so a change between the ask and its answer is not lost; a push always wins
    // over the (older) answer to the ask.
    let pushed = false
    const off = window.remote.onState((next) => {
      pushed = true
      setState(next)
    })
    window.remote
      .getState()
      .then((first) => {
        if (alive && !pushed) setState(first)
      })
      .catch(() => console.warn('[claude-watcher][remote] code=state_get_failed'))
    return () => {
      alive = false
      off()
    }
  }, [])
  return state
}
