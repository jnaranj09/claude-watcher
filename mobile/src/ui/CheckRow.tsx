// A checkbox row: min 48 dp, a `size.checkbox` box (2 dp `outline` border, filled `on` when checked,
// no check mark: owner pick 2026-12-10), the label (and a quieter supporting line), an optional end
// text. TalkBack: role `checkbox`, `checked` and `busy` state. A busy row shows a spinner in the
// box's place and takes no press (the `ListItem` busy precedent).
import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch } from './tokens'

export interface CheckRowProps {
  label: string
  /** Drawn in place of the label text (a tag's coloured pill); `label` stays the TalkBack name. */
  content?: ReactNode
  checked: boolean
  /** This row's write is running: a spinner in the box's place, not pressable, announced busy. */
  busy?: boolean
  /** Drawn at the row's end (`Global`). */
  endText?: string
  /** A quieter line under the label (a folder's parent path). */
  supporting?: string
  onPress: () => void
  /** Only when the TalkBack name must say more than the label (`api, Global`). */
  accessibilityLabel?: string
}

export function CheckRow({
  label,
  content,
  checked,
  busy = false,
  endText,
  supporting,
  onPress,
  accessibilityLabel
}: CheckRowProps): React.JSX.Element {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked, busy }}
      disabled={busy}
      onPress={busy ? undefined : onPress}
      style={({ pressed }) => ({
        minHeight: touch.min,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.lg,
        paddingVertical: space.sm,
        backgroundColor: pressed ? withAlpha(c.on, stateLayer.pressed) : 'transparent'
      })}
    >
      {busy ? (
        <View
          style={{
            width: size.checkbox,
            height: size.checkbox,
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <ActivityIndicator color={c.onVar} size="small" />
        </View>
      ) : (
        <View
          testID="checkrow-box"
          style={{
            width: size.checkbox,
            height: size.checkbox,
            borderRadius: shape.xs,
            borderWidth: size.outlineFocus,
            borderColor: c.outline,
            backgroundColor: checked ? c.on : 'transparent'
          }}
        />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        {content ?? <Text variant="bodyLarge">{label}</Text>}
        {supporting !== undefined ? (
          <Text variant="bodyMedium" tone="onVar">
            {supporting}
          </Text>
        ) : null}
      </View>
      {endText !== undefined ? (
        <Text variant="labelMedium" tone="onVar">
          {endText}
        </Text>
      ) : null}
    </Pressable>
  )
}
