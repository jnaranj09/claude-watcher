// Whether the system keyboard is open (Android: `keyboardDidShow` / `keyboardDidHide`).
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

const isOpen = (): boolean => Keyboard.isVisible()

export function useKeyboardOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen)
}
