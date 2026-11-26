// An empty body: an 80 dp circle with a glyph, and one line. For a list that has nothing to show
// yet (the desktop is not answering) and a sheet with nothing to pick (no templates).
import { View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space } from './tokens'

export function EmptyState({ glyph, text }: { glyph: string; text: string }): React.JSX.Element {
  const c = useColors()
  return (
    <View style={{ alignItems: 'center', gap: space.lg, padding: space.xxxl }}>
      <View
        importantForAccessibility="no-hide-descendants"
        style={{
          width: size.hero,
          height: size.hero,
          borderRadius: shape.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.surfHi
        }}
      >
        <Text variant="headlineSmall" tone="onVar">
          {glyph}
        </Text>
      </View>
      <Text variant="bodyMedium" tone="onVar">
        {text}
      </Text>
    </View>
  )
}
