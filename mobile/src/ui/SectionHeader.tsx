// A heading of the one scrolling session list: the column's name and its count.
import { View } from 'react-native'
import { Text } from './Text'
import { space } from './tokens'
import type { ColorRoles } from './tokens'

export interface SectionHeaderProps {
  label: string
  count: number
  tone?: keyof ColorRoles
}

export function SectionHeader({
  label,
  count,
  tone = 'onVar'
}: SectionHeaderProps): React.JSX.Element {
  return (
    <View
      accessibilityRole="header"
      accessibilityLabel={`${label}, ${count}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingHorizontal: space.lg,
        paddingTop: space.lg,
        paddingBottom: space.xs
      }}
    >
      <Text variant="titleSmall" tone={tone}>
        {label}
      </Text>
      <Text variant="labelMedium" tone="onVar">
        {String(count)}
      </Text>
    </View>
  )
}
