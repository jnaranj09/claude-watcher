// The system keyboard (Android: `keyboardDidShow` / `keyboardDidHide`).
import { useSyncExternalStore } from 'react'
import { Keyboard } from 'react-native'

function subscribe(changed: () => void): () => void {
  const show = Keyboard.addListener('keyboardDidShow', changed)
  const hide = Keyboard.addListener('keyboardDidHide', changed)
  return () => {
    show.remove()
    hide.remove()
  }
}

const topNow = (): number | null => Keyboard.metrics()?.screenY ?? null

/** The keyboard's top edge in the window; null while it is closed. */
export function useKeyboardTop(): number | null {
  return useSyncExternalStore(subscribe, topNow)
}

export function useKeyboardOpen(): boolean {
  return useKeyboardTop() !== null
}
