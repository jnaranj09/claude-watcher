// A button's async action: busy while it runs, and one failure line after it fails (every action
// ends in visible feedback, mobile-design.md). Never throws into the screen.
import { useCallback, useState } from 'react'

export interface Action {
  busy: boolean
  failed: boolean
  run: (work: () => Promise<void>) => Promise<boolean>
  clear: () => void
}

export function useAction(): Action {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = useCallback(async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setFailed(false)
    try {
      await work()
      return true
    } catch {
      setFailed(true) // only the fact: the cause can carry session content
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  const clear = useCallback(() => setFailed(false), [])
  return { busy, failed, run, clear }
}
