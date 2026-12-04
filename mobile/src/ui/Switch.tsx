// An M3 switch. The 52 x 32 track is smaller than a touch target, so `hitSlop` grows the area to 48 dp.
import { Pressable, View } from 'react-native'
import { useColors } from './theme'
import { control, shape, size, space, touch } from './tokens'

export interface SwitchProps {
  value: boolean
  onValueChange: (next: boolean) => void
  label: string
  disabled?: boolean
}

export function Switch({
  value,
  onValueChange,
  label,
  disabled = false
}: SwitchProps): React.JSX.Element {
  const c = useColors()
  const slop = (touch.min - control.switchHeight) / 2
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      hitSlop={{ top: slop, bottom: slop, left: space.none, right: space.none }}
      onPress={() => onValueChange(!value)}
      style={{
        width: control.switchWidth,
        height: control.switchHeight,
        borderRadius: shape.full,
        justifyContent: 'center',
        backgroundColor: value ? c.primary : c.surfHst,
        borderWidth: size.outlineFocus,
        borderColor: value ? c.primary : c.outline
      }}
    >
      <View
        style={{
          width: control.switchThumb,
          height: control.switchThumb,
          borderRadius: shape.full,
          marginHorizontal: space.xs,
          alignSelf: value ? 'flex-end' : 'flex-start',
          backgroundColor: value ? c.onPrimary : c.outline
        }}
      />
    </Pressable>
  )
}
