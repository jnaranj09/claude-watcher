// A button: filled, tonal, outlined, text, or `deny` (an outlined error button, for Deny). 48 dp
// tall at least, with an M3 pressed state layer. Screens never style a button; they pick a variant.
import type { ComponentRef, Ref } from 'react'
import { Pressable, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { filterButtonLabel } from '@shared/copy/filterTerms'
import { usePressScale } from './pressScale'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch, type ColorRoles } from './tokens'

export type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'text' | 'deny'

export interface ButtonProps {
  label: string
  onPress: () => void
  variant?: ButtonVariant
  disabled?: boolean
  /** A running action: not pressable again, announced as busy. */
  busy?: boolean
  /** Share the row's width with its neighbours (the Deny and Allow strip). */
  fill?: boolean
  /** A number badge after the label (the Filter button: types on). Nothing at 0 or unset. A count
   *  implies the shared `Filter` label: the TalkBack name becomes `filterButtonLabel(n)` (`Filter, <n> on`),
   *  whatever `label` says. */
  count?: number
  /** Only when the TalkBack name must say more than the label (Allow: send 1). */
  accessibilityLabel?: string
  testID?: string
  /** A handle to the button, for a screen that moves TalkBack focus to it. */
  focusRef?: Ref<ComponentRef<typeof Pressable>>
}

const LOOK: Record<
  ButtonVariant,
  { bg: keyof ColorRoles | null; fg: keyof ColorRoles; border: keyof ColorRoles | null }
> = {
  filled: { bg: 'primary', fg: 'onPrimary', border: null },
  tonal: { bg: 'primaryCtr', fg: 'onPrimaryCtr', border: null },
  outlined: { bg: null, fg: 'primary', border: 'outline' },
  text: { bg: null, fg: 'primary', border: null },
  deny: { bg: null, fg: 'error', border: 'error' }
}

export function Button({
  label,
  onPress,
  variant = 'filled',
  disabled = false,
  busy = false,
  fill = false,
  count,
  accessibilityLabel,
  testID,
  focusRef
}: ButtonProps): React.JSX.Element {
  const c = useColors()
  const off = disabled || busy
  const look = LOOK[variant]
  const press = usePressScale()
  const counted = count !== undefined && count > 0
  return (
    <Animated.View style={[press.style, fill ? { flex: 1 } : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (counted ? filterButtonLabel(count) : label)}
        accessibilityState={{ disabled: off, busy }}
        disabled={off}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        testID={testID}
        ref={focusRef}
        style={({ pressed }) => [
          {
            flexDirection: 'row',
            minHeight: touch.min,
            minWidth: touch.min,
            paddingHorizontal: variant === 'text' ? space.md : space.xl,
            borderRadius: shape.sm,
            borderWidth: size.hairline,
            borderColor: look.border === null ? 'transparent' : c[look.border],
            backgroundColor: pressed
              ? withAlpha(c[look.fg], stateLayer.pressed)
              : look.bg === null
                ? 'transparent'
                : c[look.bg],
            alignItems: 'center',
            justifyContent: 'center',
            gap: space.sm,
            opacity: off ? stateLayer.disabled : 1
          },
          fill ? { flex: 1 } : null
        ]}
      >
        <Text variant="labelLarge" tone={look.fg}>
          {label}
        </Text>
        {counted ? (
          <View
            testID="button-count"
            importantForAccessibility="no-hide-descendants"
            style={{
              minWidth: size.badge,
              minHeight: size.badge,
              paddingHorizontal: space.xs,
              borderRadius: shape.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c[look.fg]
            }}
          >
            <Text variant="labelSmall" tone={look.bg ?? 'bg'}>
              {count}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  )
}
