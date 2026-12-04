// Press feedback (phone-motion D6): the pressable scales to `motion.pressScale` on press-in and
// springs back on press-out. One hook for Button, IconButton, ListItem and NeedsCard. A caller's
// own `onPressIn`/`onPressOut` (the session list's press hold) still run: this composes, it never
// replaces. Put `style` on an `Animated.View` that wraps the `Pressable`, so the 48 dp touch
// target and the state layer are the Pressable's own and only the drawn result scales.
import { useCallback } from 'react'
import { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { motion } from './tokens'

export interface PressScale {
  style: ReturnType<typeof useAnimatedStyle>
  onPressIn: () => void
  onPressOut: () => void
}

/** Outside the hook: the React Compiler lint treats a hook's shared value as immutable inside it. */
function springTo(shared: { value: number }, to: number): void {
  shared.value = withSpring(to, motion.springSnappy)
}

export function usePressScale(caller?: {
  onPressIn?: (() => void) | undefined
  onPressOut?: (() => void) | undefined
}): PressScale {
  const scale = useSharedValue(1)
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const callerIn = caller?.onPressIn
  const callerOut = caller?.onPressOut
  const onPressIn = useCallback(() => {
    springTo(scale, motion.pressScale)
    callerIn?.()
  }, [scale, callerIn])
  const onPressOut = useCallback(() => {
    springTo(scale, 1)
    callerOut?.()
  }, [scale, callerOut])
  return { style, onPressIn, onPressOut }
}
