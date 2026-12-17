// An M3 segmented button (spec 2026-12-16 "Phone" SegmentedButton, D49): two or three segments in
// one outlined pill, exactly one selected. The selected segment is `secondaryCtr` with a check
// before its label; each segment is a TalkBack `radio` named by its label, at least 48 dp each way.
// Pressing the selected segment changes nothing (the switch is idempotent, D26).
import { Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch } from './tokens'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
}

export interface SegmentedButtonProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  testID?: string
}

export function SegmentedButton<T extends string>({
  options,
  value,
  onChange,
  testID
}: SegmentedButtonProps<T>): React.JSX.Element {
  const c = useColors()
  return (
    <View
      accessibilityRole="radiogroup"
      testID={testID}
      style={{
        flexDirection: 'row',
        borderRadius: shape.full,
        borderWidth: size.hairline,
        borderColor: c.outline,
        overflow: 'hidden'
      }}
    >
      {options.map((option, i) => {
        const selected = option.value === value
        const fg = selected ? 'onSecondaryCtr' : 'on'
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: selected, selected }}
            onPress={() => {
              if (!selected) onChange(option.value)
            }}
            style={({ pressed }) => ({
              flex: 1,
              flexDirection: 'row',
              minHeight: touch.min,
              minWidth: touch.min,
              paddingHorizontal: space.md,
              alignItems: 'center',
              justifyContent: 'center',
              gap: space.sm,
              borderLeftWidth: i === 0 ? 0 : size.hairline,
              borderLeftColor: c.outline,
              backgroundColor: pressed
                ? withAlpha(c[fg], stateLayer.pressed)
                : selected
                  ? c.secondaryCtr
                  : 'transparent'
            })}
          >
            {selected ? (
              <Text variant="labelLarge" tone={fg} importantForAccessibility="no">
                ✓
              </Text>
            ) : null}
            <Text variant="labelLarge" tone={fg}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
