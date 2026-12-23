// The message box's round button (`Send`, `Stop`): a 36 dp circle with an icon, inside a 48 dp
// pressable. The icon is decorative: `label` is the TalkBack name. Disabled is told by its own
// colours, not by fading.
import { ActivityIndicator, Image, Pressable, View, type ImageSourcePropType } from 'react-native'
import Animated from 'react-native-reanimated'
import { usePressScale } from './pressScale'
import { useColors, withAlpha } from './theme'
import { shape, size, stateLayer, touch, type ColorRoles } from './tokens'

export interface ActionButtonProps {
  icon: ImageSourcePropType
  label: string
  onPress: () => void
  tone?: 'primary' | 'neutral'
  disabled?: boolean
  /** A running action: a spinner, not pressable again, announced as busy. */
  busy?: boolean
  testID?: string
}

type Look = { ground: keyof ColorRoles; ink: keyof ColorRoles }

const LOOK: Record<'primary' | 'neutral' | 'disabled', Look> = {
  primary: { ground: 'primary', ink: 'onPrimary' },
  neutral: { ground: 'surfHst', ink: 'on' },
  disabled: { ground: 'surfHst', ink: 'outline' }
}

export function ActionButton({
  icon,
  label,
  onPress,
  tone = 'primary',
  disabled = false,
  busy = false,
  testID
}: ActionButtonProps): React.JSX.Element {
  const c = useColors()
  const press = usePressScale()
  const off = disabled || busy
  const look = LOOK[disabled ? 'disabled' : tone]
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: off, busy }}
        disabled={off}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        testID={testID}
        style={{
          width: touch.min,
          height: touch.min,
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        {({ pressed }) => (
          <View
            style={{
              width: size.action,
              height: size.action,
              borderRadius: shape.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c[look.ground]
            }}
          >
            {pressed ? (
              <View
                style={{
                  position: 'absolute',
                  width: size.action,
                  height: size.action,
                  borderRadius: shape.full,
                  backgroundColor: withAlpha(c[look.ink], stateLayer.pressed)
                }}
              />
            ) : null}
            {busy ? (
              <ActivityIndicator size={size.actionIcon} color={c[look.ink]} />
            ) : (
              <Image
                source={icon}
                accessible={false}
                importantForAccessibility="no"
                style={{ width: size.actionIcon, height: size.actionIcon, tintColor: c[look.ink] }}
              />
            )}
          </View>
        )}
      </Pressable>
    </Animated.View>
  )
}
