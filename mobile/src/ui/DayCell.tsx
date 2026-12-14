// A day of the filter sheet's month grid (spec 2026-12-10 phone tags, "Day mode"): at least 48 dp
// each way (`touch.min`), so 7 fill a 360 dp window's tight sheet body; the grid is the one
// exception to the 8 dp gap rule. Today is outlined (`on`), the pick is filled (`on`, its number in
// `bg`), a future day is at `stateLayer.disabled` and takes no press; the pressed state is the M3
// state layer. TalkBack: role `button`, the full date as its name, `selected` and `disabled`.
import { Pressable } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, stateLayer, touch } from './tokens'

export interface DayCellProps {
  /** The day of the month it shows (`8`). */
  day: number
  /** Its full date, the TalkBack name (`Tuesday, December 8, 2026`). */
  label: string
  today: boolean
  picked: boolean
  /** A future day: drawn faint, not pressable. */
  disabled: boolean
  onPress: () => void
}

export function DayCell({
  day,
  label,
  today,
  picked,
  disabled,
  onPress
}: DayCellProps): React.JSX.Element {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: picked }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: touch.min,
        minHeight: touch.min,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: shape.full,
        borderWidth: today ? size.hairline : 0,
        borderColor: c.on,
        backgroundColor: picked
          ? c.on
          : pressed
            ? withAlpha(c.on, stateLayer.pressed)
            : 'transparent',
        opacity: disabled ? stateLayer.disabled : 1
      })}
    >
      <Text variant="bodyLarge" tone={picked ? 'bg' : 'on'}>
        {day}
      </Text>
    </Pressable>
  )
}
