// The system back button or gesture (predictive back, `app.json`): `handler` returns true when it
// handled the press, false to let the system leave the app.
import { useEffect } from 'react'
import { BackHandler } from 'react-native'

export function useBack(handler: () => boolean): void {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handler)
    return () => sub.remove()
  }, [handler])
}
