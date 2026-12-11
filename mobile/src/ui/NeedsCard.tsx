// A Needs you session as a large card with a 2 dp gold border and no fill (owner picks: list C with B's cards, then the open look, 2026-12-04): the name, what it
// waits for (`Bash: npm run test`, in monospace) and how long. The whole card is the touch target;
// its More actions button is a separate IconButton beside it.
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { usePressScale } from './pressScale'
import { StatusMark } from './StatusMark'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer } from './tokens'

export interface NeedsCardProps {
  status: string
  name: string
  /** `Bash: npm run test`; absent when no tool waits. */
  command?: string
  age: string
  accessibilityLabel: string
  /** Drawn under the command (a session's tag pills). */
  footer?: ReactNode
  /** Appended to the TalkBack name (`, tags: a, b`). */
  accessibilityTagsSuffix?: string
  onPress: () => void
  /** A finger goes down on it / leaves it (the session list holds its layout meanwhile, D4). */
  onPressIn?: () => void
  onPressOut?: () => void
}

export function NeedsCard({
  status,
  name,
  command,
  age,
  accessibilityLabel,
  footer,
  accessibilityTagsSuffix = '',
  onPress,
  onPressIn,
  onPressOut
}: NeedsCardProps): React.JSX.Element {
  const c = useColors()
  const press = usePressScale({ onPressIn, onPressOut })
  return (
    <Animated.View style={[press.style, { flex: 1, minWidth: 0 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}${accessibilityTagsSuffix}`}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={({ pressed }) => ({
          minHeight: size.listItemTwo,
          gap: space.sm,
          paddingTop: space.md,
          paddingBottom: space.lg,
          paddingHorizontal: space.lg,
          borderRadius: shape.md,
          borderWidth: size.outlineFocus,
          borderColor: c.needsInk,
          // No fill at rest; only the pressed state layer fills.
          backgroundColor: pressed ? withAlpha(c.on, stateLayer.pressed) : undefined
        })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <StatusMark status="needs" />
          <Text variant="labelMedium" tone="needsInk">
            {status}
          </Text>
          <Text variant="labelMedium" tone="onVar">
            {age}
          </Text>
        </View>
        <Text variant="titleMedium" numberOfLines={1}>
          {name}
        </Text>
        {command !== undefined ? (
          <Text variant="bodySmall" tone="onVar" mono numberOfLines={2}>
            {command}
          </Text>
        ) : null}
        {footer}
      </Pressable>
    </Animated.View>
  )
}
