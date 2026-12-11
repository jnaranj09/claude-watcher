// A filter chip: 32 dp body inside a 48 dp touch row (M3 chips are 32 dp; the target is not).
// With `removeLabel` it is a removable pill (the Past list's active filters): the selected look, a
// trailing ×, role `button` named by `removeLabel`, and `onPress` removes it.
import type { ComponentRef, Ref } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { control, shape, size, space, touch } from './tokens'

export interface ChipProps {
  label: string
  selected: boolean
  onPress: () => void
  /** A toggle (a type's presets): role `checkbox` with `checked`, so TalkBack says a press clears it. */
  toggle?: boolean
  /** Makes it a removable pill: this is its TalkBack name (`Remove the ended filter`). */
  removeLabel?: string
  /** A handle to the chip, for a screen that moves TalkBack focus to it. */
  focusRef?: Ref<ComponentRef<typeof Pressable>>
}

function a11y(
  label: string,
  selected: boolean,
  toggle: boolean,
  removeLabel: string | undefined
): {
  accessibilityRole: 'button' | 'checkbox' | 'radio'
  accessibilityLabel: string
  accessibilityState: { checked: boolean } | { selected: boolean } | Record<string, never>
} {
  if (removeLabel !== undefined) {
    return { accessibilityRole: 'button', accessibilityLabel: removeLabel, accessibilityState: {} }
  }
  return toggle
    ? {
        accessibilityRole: 'checkbox',
        accessibilityLabel: label,
        accessibilityState: { checked: selected }
      }
    : { accessibilityRole: 'radio', accessibilityLabel: label, accessibilityState: { selected } }
}

export function Chip({
  label,
  selected,
  onPress,
  toggle = false,
  removeLabel,
  focusRef
}: ChipProps): React.JSX.Element {
  const c = useColors()
  const removable = removeLabel !== undefined
  const on = selected || removable
  return (
    <Pressable
      {...a11y(label, selected, toggle, removeLabel)}
      onPress={onPress}
      ref={focusRef}
      style={{ minHeight: touch.min, minWidth: touch.min, justifyContent: 'center' }}
    >
      <View
        style={{
          minHeight: control.chipHeight,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          paddingHorizontal: space.lg,
          borderRadius: shape.sm,
          borderWidth: size.hairline,
          borderColor: on ? c.primaryCtr : c.outline,
          backgroundColor: on ? c.primaryCtr : 'transparent'
        }}
      >
        <Text variant="labelLarge" tone={on ? 'onPrimaryCtr' : 'onVar'}>
          {label}
        </Text>
        {removable ? (
          <Text variant="labelLarge" tone="onPrimaryCtr">
            ×
          </Text>
        ) : null}
      </View>
    </Pressable>
  )
}
