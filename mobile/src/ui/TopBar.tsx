// The M3 top app bar: a leading IconButton (back), a title with an optional subtitle, and trailing
// IconButtons. `titleAction` makes the title a button (the workspace switcher); `trailingNode` is
// something that is not a button, before the trailing buttons (the Connected pill). The bar is a
// card hanging from the top edge, the launch sheet upside down (owner pick): full width, the sheet's
// `surfLo` ground, only the bottom corners rounded (`shape.xl`). It holds the status bar inset
// (edge-to-edge), so the card starts at the very top of the screen.
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { IconButton } from './IconButton'
import { Text } from './Text'
import { useColors } from './theme'
import { useSafeAreaInsets } from './insets'
import { shape, size, space, touch, type ColorRoles } from './tokens'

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
  /** Something that is not a button, before the trailing buttons (the Connected pill). */
  trailingNode?: ReactNode
  /** The title is a button (the workspace switcher): a tap opens the choice. */
  titleAction?: { label: string; onPress: () => void }
  /** The terminal's 56 dp bar. */
  small?: boolean
}

export function TopBar({
  title,
  subtitle,
  subtitleTone = 'onVar',
  leading,
  trailing = [],
  trailingNode,
  titleAction,
  small = false
}: TopBarProps): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const titleBlock = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text
          variant={small ? 'titleMedium' : 'titleLarge'}
          numberOfLines={1}
          accessibilityRole="header"
        >
          {title}
        </Text>
        {titleAction !== undefined ? (
          <Text variant="titleMedium" tone="onVar" importantForAccessibility="no">
            ▾
          </Text>
        ) : null}
      </View>
      {subtitle !== undefined ? (
        <Text variant="labelMedium" tone={subtitleTone} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </>
  )
  return (
    <View
      style={{
        paddingTop: insets.top,
        paddingHorizontal: space.xs,
        backgroundColor: c.surfLo,
        borderBottomLeftRadius: shape.xl,
        borderBottomRightRadius: shape.xl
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
        {titleAction !== undefined ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${titleAction.label}: ${title}`}
            onPress={titleAction.onPress}
            style={{ flex: 1, minWidth: 0, minHeight: touch.min, justifyContent: 'center' }}
          >
            {titleBlock}
          </Pressable>
        ) : (
          <View style={{ flex: 1, minWidth: 0 }}>{titleBlock}</View>
        )}
        {trailingNode}
        {trailing.map((action) => (
          <IconButton key={action.label} {...action} />
        ))}
      </View>
    </View>
  )
}
