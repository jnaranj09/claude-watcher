// An M3 segmented button (spec 2026-12-16 "Phone" SegmentedButton, D49), in the app's rounded
// look (owner pick, 2026-12-17, "rounded track"): two or three tabs on one full-width `surfLo` track,
// exactly one selected, drawn as a `secondaryCtr` pill (no check mark). Each tab shows its optional
// `icon` (`size.iconSmall`, always `onVar`, like the app's other icons) before its label; the
// selected label is `onSecondaryCtr`, the others `onVar`. Tabs are `size.compact` high and `hitSlop`
// grows each to 48 dp. Each tab is a TalkBack `radio` named by its label. Pressing the selected tab
// changes nothing (the switch is idempotent, D26).
import { Image, Pressable, View, type ImageSourcePropType } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch } from './tokens'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  /** Drawn before the label (white glyph, tinted `onVar`). */
  icon?: ImageSourcePropType
}

export interface SegmentedButtonProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  testID?: string
}

/** Grows a compact tab to the 48 dp touch floor, above and below. */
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
        flexDirection: 'row',
        padding: space.xs,
        borderRadius: shape.full,
        backgroundColor: c.surfLo
      }}
    >
      {options.map((option) => {
        const selected = option.value === value
        const fg = selected ? 'onSecondaryCtr' : 'onVar'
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
              flex: 1,
              flexDirection: 'row',
              height: size.compact,
              minWidth: touch.min,
              paddingHorizontal: space.md,
              gap: space.sm,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: shape.full,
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
                style={{ width: size.iconSmall, height: size.iconSmall, tintColor: c.onVar }}
              />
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
