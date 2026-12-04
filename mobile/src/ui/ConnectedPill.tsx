// The Connected state in the top bar: a small green dot and the word. Green is a status colour only.
// The pill is `surfHst`, well lighter than the `surfLo` bar, so it stays visible on it. `compact`
// drops the word and keeps the dot in a circle (a narrow top bar gives the room to the workspace
// name); TalkBack still hears the word.
import { View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space } from './tokens'

export function ConnectedPill({
  label,
  compact = false
}: {
  label: string
  compact?: boolean
}): React.JSX.Element {
  const c = useColors()
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        // Compact holds only the dot: the same padding on every side makes it a circle.
        paddingHorizontal: compact ? space.xs : space.md,
        paddingVertical: space.xs,
        borderRadius: shape.full,
        backgroundColor: c.surfHst
      }}
    >
      <View
        style={{
          width: size.dot,
          height: size.dot,
          borderRadius: shape.full,
          backgroundColor: c.ok
        }}
      />
      {compact ? null : (
        <Text variant="labelMedium" tone="onVar">
          {label}
        </Text>
      )}
    </View>
  )
}
