// The compact banner card under the top bar for a passing connection state (owner pick, device
// pass): a status icon, a short title, the detail, `Last contact · Last tried` on a smaller line, and
// `Try again` inline. While it tries, the action is a short spinner. `error` is the refused tone.
import { ActivityIndicator, Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch } from './tokens'

export interface ConnectionCardProps {
  tone: 'info' | 'error'
  title: string
  detail: string | null
  meta: string | null
  /** The inline action; absent while the connection is already being tried. */
  actionLabel?: string
  onAction?: () => void
  /** A try is running: the action is a spinner. */
  busy?: boolean
  /** The icon is a spinner too (connecting). */
  working?: boolean
  testID?: string
}

export function ConnectionCard({
  tone,
  title,
  detail,
  meta,
  actionLabel,
  onAction,
  busy = false,
  working = false,
  testID
}: ConnectionCardProps): React.JSX.Element {
  const c = useColors()
  const error = tone === 'error'
  const fg = error ? 'onErrorCtr' : 'on'
  const sub = error ? 'onErrorCtr' : 'onVar'
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        marginHorizontal: space.md,
        marginVertical: space.sm,
        paddingVertical: space.md,
        paddingLeft: space.md,
        paddingRight: space.sm,
        borderRadius: shape.md,
        borderWidth: error ? 0 : size.hairline,
        borderColor: c.outlineVar,
        backgroundColor: error ? c.errorCtr : c.surfHi
      }}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        style={{
          width: size.statusIcon,
          height: size.statusIcon,
          borderRadius: shape.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: error ? 'transparent' : c.surfHst,
          borderWidth: error ? size.outlineFocus : 0,
          borderColor: c.error
        }}
      >
        {working ? (
          <ActivityIndicator color={c.on} />
        ) : (
          <Text variant="titleMedium" tone={error ? 'error' : 'on'}>
            !
          </Text>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
        <Text variant="titleSmall" tone={fg}>
          {title}
        </Text>
        {detail !== null ? (
          <Text variant="bodyMedium" tone={sub}>
            {detail}
          </Text>
        ) : null}
        {meta !== null ? (
          <Text variant="bodySmall" tone={sub}>
            {meta}
          </Text>
        ) : null}
      </View>
      {busy ? (
        <View
          accessibilityLabel={actionLabel}
          accessibilityState={{ busy: true }}
          style={{
            minWidth: touch.min,
            minHeight: touch.min,
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <ActivityIndicator color={c[fg]} />
        </View>
      ) : actionLabel !== undefined && onAction !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onAction}
          style={({ pressed }) => ({
            minWidth: touch.min,
            minHeight: touch.min,
            paddingHorizontal: space.md,
            borderRadius: shape.sm,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? withAlpha(c[fg], stateLayer.pressed) : 'transparent'
          })}
        >
          <Text variant="labelLarge" tone={fg}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}
