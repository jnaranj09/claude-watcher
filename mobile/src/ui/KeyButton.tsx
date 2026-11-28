// One extra key (Esc, Tab, an arrow): a 48 x 48 dp key with a monospace label. A latching modifier
// (Ctrl, Alt) shows `latched` until its chunk is sent. A key with `repeat` (the arrows) ticks while
// held: a tap still sends once on release through `onPress`; a hold calls `repeat.onTick` on the
// caller's timing, and the release after a tick sends nothing more. Lifting the finger, a scroll of
// the row (Pressable ends the press), the key turning disabled or unmount stops it.
import { useEffect, useRef } from 'react'
import { Pressable } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, stateLayer, touch } from './tokens'

export interface KeyButtonProps {
  label: string
  /** The TalkBack name (`↑` reads `Arrow up`). */
  name: string
  onPress: () => void
  latched?: boolean
  disabled?: boolean
  /** Held down, the key ticks: `onTick(n)` after `delayMs(n)` (n = 0 is the first tick). */
  repeat?: KeyRepeat | undefined
}

export interface KeyRepeat {
  delayMs: (tick: number) => number
  onTick: (tick: number) => void
}

export function KeyButton({
  label,
  name,
  onPress,
  latched = false,
  disabled = false,
  repeat
}: KeyButtonProps): React.JSX.Element {
  const c = useColors()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A tick fired during this press, so its release sends nothing more.
  const ticked = useRef(false)
  const latestRepeat = useRef(repeat)
  useEffect(() => {
    latestRepeat.current = repeat
  })

  const stop = (): void => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  const schedule = (tick: number): void => {
    const r = latestRepeat.current
    if (r === undefined) return
    timer.current = setTimeout(() => {
      ticked.current = true
      latestRepeat.current?.onTick(tick)
      schedule(tick + 1)
    }, r.delayMs(tick))
  }

  useEffect(() => {
    if (disabled) stop()
  }, [disabled])
  useEffect(() => stop, [])

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected: latched, disabled }}
      disabled={disabled}
      onPressIn={() => {
        stop()
        ticked.current = false
        schedule(0)
      }}
      onPressOut={stop}
      onPress={() => {
        if (!ticked.current) onPress()
      }}
      style={{
        width: touch.min,
        height: touch.min,
        borderRadius: shape.sm,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: latched ? c.primaryCtr : c.kbdKey,
        borderWidth: latched ? size.outlineFocus : 0,
        borderColor: c.primary,
        opacity: disabled ? stateLayer.disabled : 1
      }}
    >
      <Text variant="labelLarge" mono tone={latched ? 'onPrimaryCtr' : 'kbdText'}>
        {label}
      </Text>
    </Pressable>
  )
}
