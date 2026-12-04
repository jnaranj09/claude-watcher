// A banner under the top bar: a glyph, one to two lines of text, and an optional action. `error`
// is for a state that needs the operator (refused, removed, update); `info` for a retry in progress.
import { View } from 'react-native'
import { Button } from './Button'
import { Text } from './Text'
import { useColors } from './theme'
import { size, space } from './tokens'

export interface BannerProps {
  lines: string[]
  glyph?: string
  tone?: 'info' | 'error'
  actionLabel?: string
  onAction?: () => void
  testID?: string
}

export function Banner({
  lines,
  glyph = '!',
  tone = 'info',
  actionLabel,
  onAction,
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
        flexWrap: 'wrap',
        gap: space.md,
        padding: space.lg,
        backgroundColor: error ? c.errorCtr : c.surfHi,
        borderBottomWidth: size.hairline,
        borderBottomColor: c.outlineVar
      }}
    >
      <Text variant="titleMedium" tone={fg} importantForAccessibility="no">
        {glyph}
      </Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        {lines.map((line) => (
          <Text key={line} variant="bodyMedium" tone={fg}>
            {line}
          </Text>
        ))}
      </View>
      {actionLabel !== undefined && onAction !== undefined ? (
        <View style={{ width: '100%', alignItems: 'flex-end' }}>
          <Button variant="text" label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  )
}
