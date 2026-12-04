// A session terminal main stopped for a caller that is not this window (a phone Archive or Delete,
// `CH.launchTerminalGone`): drop its entry, so the pane does not freeze on the last screen
// (device pass D2). Subscribed once, outside SMOKE; a missing bridge (a unit test that does not
// stub it) is "no push".
import { useEffect } from 'react'
import { terminalGone } from '../lib/sessionExit'

export function useTerminalGone(smoke: boolean): void {
  useEffect(() => {
    if (smoke) return
    if (typeof window.launch.onTerminalGone !== 'function') return
    return window.launch.onTerminalGone(({ terminalId }) => terminalGone(terminalId))
  }, [smoke])
}
