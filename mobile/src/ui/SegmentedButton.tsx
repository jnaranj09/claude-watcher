// An M3 segmented button (spec 2026-12-16 "Phone" SegmentedButton, D49), in the app's rounded
// look (owner pick, 2026-12-17, "rounded track"): two or three tabs on one full-width `surfLo` track,
// exactly one selected, drawn as a `secondaryCtr` pill (no check mark). Each tab shows its optional
// `icon` (`size.iconSmall`, always `onVar`, like the app's other icons) before its label; the
// selected label is `onSecondaryCtr`, the others `onVar`. Tabs are `size.compact` high and `hitSlop`
// grows each to 48 dp. Each tab is a TalkBack `radio` named by its label. Pressing the selected tab
// changes nothing (the switch is idempotent, D26).
// The pill slides from tab to tab (owner, 2026-12-17): once the track has measured itself, the
// pill is one view under the tabs, moved with `motion.springSettle`, whose overshoot is clamped so
// it never bounces (owner, 2026-12-18). The system's reduced-motion setting wins
// (`ReduceMotion.System` by default); its first place is set without motion. Before the first
// measure the selected tab paints its own pill, so a frame never shows none.
import { useEffect, useRef, useState } from 'react'
import { Image, Pressable, View, type ImageSourcePropType } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { Text } from './Text'
import { useColors } from './theme'
import { motion, shape, size, space, touch } from './tokens'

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
  const [trackWidth, setTrackWidth] = useState(0)
  const tabWidth = trackWidth > 0 ? (trackWidth - 2 * space.xs) / options.length : 0
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  )
  const x = useSharedValue(0)
  const placed = useRef(false)
  useEffect(() => {
    if (tabWidth === 0) return
    const to = index * tabWidth
    if (placed.current) x.value = withSpring(to, motion.springSettle)
    else x.value = to
    placed.current = true
  }, [index, tabWidth, x])
  const pillMotion = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))
  const sliding = tabWidth > 0
  return (
    <View
      accessibilityRole="radiogroup"
      testID={testID}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      style={{
        flexDirection: 'row',
        padding: space.xs,
        borderRadius: shape.full,
        backgroundColor: c.surfLo
      }}
    >
      {sliding ? (
        <Animated.View
          testID={testID === undefined ? undefined : `${testID}-pill`}
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: space.xs,
              left: space.xs,
              width: tabWidth,
              height: size.compact,
              borderRadius: shape.full,
              backgroundColor: c.secondaryCtr
            },
            pillMotion
          ]}
        />
      ) : null}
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
            // No pressed fill (owner, 2026-12-18): only the pill, arriving by its slide, lights a
            // tab, so a finger on the other tab never shows two light tabs at once.
            style={{
              flex: 1,
              flexDirection: 'row',
              height: size.compact,
              minWidth: touch.min,
              paddingHorizontal: space.md,
              gap: space.sm,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: shape.full,
              backgroundColor: selected && !sliding ? c.secondaryCtr : 'transparent'
            }}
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
