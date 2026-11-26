// A 48 x 48 dp round button holding one glyph. The glyph is decorative: `label` is the TalkBack name.
import { Pressable } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, stateLayer, touch, type ColorRoles } from './tokens'

export interface IconButtonProps {
  glyph: string
  label: string
  onPress: () => void
  tone?: keyof ColorRoles
  disabled?: boolean
  testID?: string
}

export function IconButton({
  glyph,
  label,
  onPress,
  tone = 'onVar',
  disabled = false,
  testID
}: IconButtonProps): React.JSX.Element {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        width: touch.min,
        height: touch.min,
        borderRadius: shape.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? withAlpha(c[tone], stateLayer.pressed) : 'transparent',
        opacity: disabled ? stateLayer.disabled : 1
      })}
    >
      <Text variant="titleLarge" tone={tone} importantForAccessibility="no">
        {glyph}
      </Text>
    </Pressable>
  )
}
