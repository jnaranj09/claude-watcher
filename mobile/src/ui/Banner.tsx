// A banner card under the top bar, the same card as `ConnectionCard`: a 40 dp status circle (the
// `glyph`, `!` by default), one to two lines of text, and an optional text action at the right.
// `error` is for a state that needs the operator (refused, removed, update): `errorCtr` fill and
// an `error` ring; `info` for a retry in progress: `surfHi` fill, hairline border, `surfHst` disk.
// `inset` (default true) keeps the card's outer margins; pass `false` inside a `Dialog`, which
// already pads its content.
import { Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer, touch } from './tokens'

export interface BannerProps {
  lines: string[]
  glyph?: string
  tone?: 'info' | 'error'
  actionLabel?: string
  onAction?: () => void
  /** Keep the card's outer margins; `false` inside a `Dialog`. */
  inset?: boolean
  testID?: string
}

export function Banner({
  lines,
  glyph = '!',
  tone = 'info',
  actionLabel,
  onAction,
  inset = true,
  testID
}: BannerProps): React.JSX.Element {
  const c = useColors()
  const error = tone === 'error'
  const fg = error ? 'onErrorCtr' : 'on'
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        marginHorizontal: inset ? space.md : 0,
        marginVertical: inset ? space.sm : 0,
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
        <Text variant="titleMedium" tone={error ? 'error' : 'on'}>
          {glyph}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {lines.map((line) => (
          <Text key={line} variant="bodyMedium" tone={fg}>
            {line}
          </Text>
        ))}
      </View>
      {actionLabel !== undefined && onAction !== undefined ? (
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
