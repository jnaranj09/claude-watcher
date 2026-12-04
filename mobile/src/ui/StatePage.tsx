// The full page for a state that blocks until the phone acts (device removed, update, bad address):
// a big icon, a title, the detail, and at most one big action.
import { View } from 'react-native'
import { Button } from './Button'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space } from './tokens'

export interface StatePageProps {
  title: string
  detail: string
  actionLabel?: string
  onAction?: () => void
}

export function StatePage({
  title,
  detail,
  actionLabel,
  onAction
}: StatePageProps): React.JSX.Element {
  const c = useColors()
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: space.xxxl,
        gap: space.md
      }}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        style={{
          width: size.hero,
          height: size.hero,
          borderRadius: shape.full,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: space.xxl,
          backgroundColor: c.errorCtr
        }}
      >
        <Text variant="headlineSmall" tone="error">
          !
        </Text>
      </View>
      <Text variant="headlineSmall" accessibilityRole="alert">
        {title}
      </Text>
      <Text variant="bodyMedium" tone="onVar">
        {detail}
      </Text>
      {actionLabel !== undefined && onAction !== undefined ? (
        <View style={{ alignSelf: 'stretch', marginTop: space.xxl }}>
          <Button label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  )
}
