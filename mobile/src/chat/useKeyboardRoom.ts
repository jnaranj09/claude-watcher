// How much of a view the keyboard covers, for padding inside it. Both edges are read in the window,
// so it stays right when something above the view (the connection banner) comes or goes while the
// keyboard is open; React Native's `KeyboardAvoidingView` does not recompute then.
import { useRef, useState, type ComponentRef, type RefObject } from 'react'
import type { View } from 'react-native'
import { useKeyboardTop } from '../screens/useKeyboard'

export function useKeyboardRoom(): {
  ref: RefObject<ComponentRef<typeof View> | null>
  /** The view's `onLayout`. Its size must not depend on `room`. */
  onLayout: () => void
  /** 0 while the keyboard is closed. */
  room: number
} {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [bottom, setBottom] = useState(0)
  const keyboardTop = useKeyboardTop()
  return {
    ref,
    onLayout: () => ref.current?.measureInWindow((_x, y, _width, height) => setBottom(y + height)),
    room: keyboardTop === null ? 0 : Math.max(0, bottom - keyboardTop)
  }
}
