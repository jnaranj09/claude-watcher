// The Connected state in the top bar: a small green dot and the word. Green is a status colour only.
// The pill is `surfHst`, well lighter than the `surfLo` bar, so it stays visible on it.
import { View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space } from './tokens'

export function ConnectedPill({ label }: { label: string }): React.JSX.Element {
  const c = useColors()
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingHorizontal: space.md,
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
      <Text variant="labelMedium" tone="onVar">
        {label}
      </Text>
    </View>
  )
}
