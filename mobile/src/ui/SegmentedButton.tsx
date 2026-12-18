// An M3 segmented button (spec 2026-12-16 "Phone" SegmentedButton, D49): two or three segments in
// one outlined pill, exactly one selected (`secondaryCtr`, no check mark: owner, 2026-12-17). A
// segment with an `icon` draws the icon only and its label is its TalkBack name; one without draws
// its label. The pill is compact (`size.compact` high, owner 2026-12-17) and `hitSlop` grows each
// segment's touch area to 48 dp. Each segment is a TalkBack `radio` named by its label. Pressing the
// selected segment changes nothing (the switch is idempotent, D26).
import { Image, Pressable, View, type ImageSourcePropType } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch } from './tokens'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  /** Drawn in place of the label (white glyph, tinted like the label). */
  icon?: ImageSourcePropType
}

export interface SegmentedButtonProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  testID?: string
}

/** Grows a compact segment to the 48 dp touch floor, above and below. */
const SLOP = (touch.min - size.compact) / 2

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
        alignSelf: 'center',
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
            hitSlop={{ top: SLOP, bottom: SLOP, left: space.none, right: space.none }}
            onPress={() => {
              if (!selected) onChange(option.value)
            }}
            style={({ pressed }) => ({
              height: size.compact,
              minWidth: Math.max(size.segment, touch.min),
              paddingHorizontal: space.md,
              alignItems: 'center',
              justifyContent: 'center',
              borderLeftWidth: i === 0 ? 0 : size.hairline,
              borderLeftColor: c.outline,
              backgroundColor: pressed
                ? withAlpha(c[fg], stateLayer.pressed)
                : selected
                  ? c.secondaryCtr
                  : 'transparent'
            })}
          >
            {option.icon !== undefined ? (
              <Image
                source={option.icon}
                accessibilityIgnoresInvertColors
                style={{ width: size.icon, height: size.icon, tintColor: c[fg] }}
              />
            ) : (
              <Text variant="labelLarge" tone={fg}>
                {option.label}
              </Text>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}
