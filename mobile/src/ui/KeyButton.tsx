// One extra key (Esc, Tab, an arrow): a 48 x 48 dp key with a monospace label. A latching modifier
// (Ctrl, Alt) shows `latched` until its chunk is sent.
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
}

export function KeyButton({
  label,
  name,
  onPress,
  latched = false,
  disabled = false
}: KeyButtonProps): React.JSX.Element {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected: latched, disabled }}
      disabled={disabled}
      onPress={onPress}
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
