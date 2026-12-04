// The system back button or gesture: `handler` returns true when it handled the press, false to let
// the system leave the app. Predictive back stays off in `app.json` (`.claude/rules/mobile-design.md`).
import { useEffect } from 'react'
import { BackHandler } from 'react-native'

export function useBack(handler: () => boolean): void {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handler)
    return () => sub.remove()
  }, [handler])
}
