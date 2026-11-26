// The M3 top app bar: a leading IconButton (drawer, back), a title with an optional subtitle, and
// trailing IconButtons. Pads the status bar inset (edge-to-edge).
import { View } from 'react-native'
import { IconButton } from './IconButton'
import { Text } from './Text'
import { useColors } from './theme'
import { useSafeAreaInsets } from './insets'
import { size, space, type ColorRoles } from './tokens'

export interface BarAction {
  glyph: string
  label: string
  onPress: () => void
}

export interface TopBarProps {
  title: string
  subtitle?: string
  subtitleTone?: keyof ColorRoles
  leading?: BarAction
  trailing?: BarAction[]
  /** The terminal's 56 dp bar. */
  small?: boolean
}

export function TopBar({
  title,
  subtitle,
  subtitleTone = 'onVar',
  leading,
  trailing = [],
  small = false
}: TopBarProps): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        paddingTop: insets.top,
        paddingHorizontal: space.xs,
        backgroundColor: c.bg
      }}
    >
      <View
        style={{
          minHeight: small ? size.topBarSmall : size.topBar,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm
        }}
      >
        {leading !== undefined ? <IconButton {...leading} /> : <View style={{ width: space.lg }} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            variant={small ? 'titleMedium' : 'titleLarge'}
            numberOfLines={1}
            accessibilityRole="header"
          >
            {title}
          </Text>
          {subtitle !== undefined ? (
            <Text variant="labelMedium" tone={subtitleTone} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {trailing.map((action) => (
          <IconButton key={action.label} {...action} />
        ))}
      </View>
    </View>
  )
}
