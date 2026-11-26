// A filter chip: 32 dp body inside a 48 dp touch row (M3 chips are 32 dp; the target is not).
import { Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { control, shape, size, space, touch } from './tokens'

export interface ChipProps {
  label: string
  selected: boolean
  onPress: () => void
}

export function Chip({ label, selected, onPress }: ChipProps): React.JSX.Element {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{ minHeight: touch.min, minWidth: touch.min, justifyContent: 'center' }}
    >
      <View
        style={{
          minHeight: control.chipHeight,
          justifyContent: 'center',
          paddingHorizontal: space.lg,
          borderRadius: shape.sm,
          borderWidth: size.hairline,
          borderColor: selected ? c.primaryCtr : c.outline,
          backgroundColor: selected ? c.primaryCtr : 'transparent'
        }}
      >
        <Text variant="labelLarge" tone={selected ? 'onPrimaryCtr' : 'onVar'}>
          {label}
        </Text>
      </View>
    </Pressable>
  )
}
