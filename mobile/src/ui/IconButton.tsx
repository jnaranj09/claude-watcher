// A 48 x 48 dp round button holding one icon image (PNG drawn white, tinted here like
// `EmptyState`; every screen passes one) or a text glyph. The icon or glyph is decorative: `label`
// is the TalkBack name. `dot` is a small status dot on the top-right corner (the workspace
// switcher: the top status in the other workspaces), ringed in `surfLo`, the top bar's ground, so
// it stays apart from the icon. `badge` is a count on the same corner (the Files icon: offers not
// yet downloaded), drawn only above 0; decorative, so the `label` says the count.
import { Image, Pressable, View, type ImageSourcePropType } from 'react-native'
import Animated from 'react-native-reanimated'
import { usePressScale } from './pressScale'
import type { Status } from './StatusMark'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch, type ColorRoles } from './tokens'

export interface IconButtonProps {
  /** A text glyph, for a button with no icon; ignored when `icon` is given. */
  glyph?: string
  /** An icon image, drawn at 24 dp in the `tone` colour. */
  icon?: ImageSourcePropType
  /** A status dot on the corner; none when absent or null. */
  dot?: Status | null
  /** A count on the corner; none when absent or 0. */
  badge?: number
  label: string
  onPress: () => void
  /** A finger goes down on it / leaves it (the session list holds its layout meanwhile, D4). */
  onPressIn?: () => void
  onPressOut?: () => void
  tone?: keyof ColorRoles
  disabled?: boolean
  testID?: string
}

const DOT_ROLE: Record<Status, keyof ColorRoles> = {
  needs: 'needsInk',
  working: 'working',
  idle: 'idle'
}

export function IconButton({
  glyph,
  icon,
  dot = null,
  badge = 0,
  label,
  onPress,
  onPressIn,
  onPressOut,
  tone = 'onVar',
  disabled = false,
  testID
}: IconButtonProps): React.JSX.Element {
  const c = useColors()
  const press = usePressScale({ onPressIn, onPressOut })
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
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
        {icon !== undefined ? (
          <Image
            source={icon}
            accessible={false}
            importantForAccessibility="no"
            style={{ width: size.icon, height: size.icon, tintColor: c[tone] }}
          />
        ) : (
          <Text variant="titleLarge" tone={tone} importantForAccessibility="no">
            {glyph}
          </Text>
        )}
        {dot !== null ? (
          <View
            testID={testID === undefined ? undefined : `${testID}-dot-${dot}`}
            importantForAccessibility="no"
            style={{
              position: 'absolute',
              top: space.sm,
              right: space.sm,
              width: size.cornerDot,
              height: size.cornerDot,
              borderRadius: shape.full,
              borderWidth: size.outlineFocus,
              borderColor: c.surfLo,
              backgroundColor: c[DOT_ROLE[dot]]
            }}
          />
        ) : null}
        {badge > 0 ? (
          <View
            testID={testID === undefined ? undefined : `${testID}-badge`}
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              top: space.xs,
              right: space.xs,
              minWidth: size.badge,
              height: size.badge,
              paddingHorizontal: space.xs,
              borderRadius: shape.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.primary
            }}
          >
            <Text variant="labelSmall" tone="onPrimary">
              {String(badge)}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  )
}
