// An M3 list item: a leading slot, one or two text lines, a meta line and a trailing slot (the
// workspace sheet's count pills). The whole row is the touch target (56 dp one line, 72 dp two lines).
// An action row (Rename, Camera, Type a path) leads with an `icon` (PNG drawn white, tinted here like
// `IconButton`); a data row (a session, a recent folder) has its own mark or none. `danger` draws
// the icon and the title in `error` (Delete). `busy` (a running action on this row, Button's pattern)
// draws a spinner at the row's end; a busy or `disabled` row is not pressable and tells TalkBack so.
import type { ComponentRef, ReactNode, Ref } from 'react'
import { ActivityIndicator, Image, Pressable, View, type ImageSourcePropType } from 'react-native'
import Animated from 'react-native-reanimated'
import { usePressScale } from './pressScale'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { size, space, stateLayer } from './tokens'

export interface ListItemProps {
  title: string
  supporting?: string
  /** The supporting line is a command or a path: monospace. */
  supportingMono?: boolean
  /** Colour role of the supporting line. */
  supportingTone?: 'onVar' | 'needsInk'
  meta?: string
  /** The chosen row of a list of choices (the shown workspace). */
  selected?: boolean
  leading?: ReactNode
  /** An action row's icon, drawn at 24 dp before the text (decorative: the title names the row). */
  icon?: ImageSourcePropType
  /** A destructive action (Delete): icon and title in `error`. */
  danger?: boolean
  /** Drawn after the meta, at the row's end (decorative: say it in `accessibilityLabel`). */
  trailing?: ReactNode
  onPress: () => void
  /** A finger goes down on it / leaves it (the session list holds its layout meanwhile, D4). */
  onPressIn?: () => void
  onPressOut?: () => void
  /** This row's action is running: a spinner at the end, not pressable, announced busy. */
  busy?: boolean
  /** Not pressable now (another row's action runs): dimmed, announced disabled. */
  disabled?: boolean
  /** The TalkBack name, when it must say more than the visible words. */
  accessibilityLabel?: string
  /** What a tap does, read by TalkBack after the label (e.g. `Open`). */
  accessibilityHint?: string
  /** Drawn under the supporting line (a session's tag pills). */
  footer?: ReactNode
  /** Appended to the TalkBack name (`, tags: a, b`). */
  accessibilityTagsSuffix?: string
  testID?: string
  /** A handle to the row, for a screen that moves TalkBack focus to it. */
  focusRef?: Ref<ComponentRef<typeof Pressable>>
}

export function ListItem({
  title,
  supporting: supportingText,
  supportingMono = false,
  supportingTone = 'onVar',
  meta,
  selected = false,
  leading,
  icon,
  danger = false,
  trailing,
  onPress,
  onPressIn,
  onPressOut,
  busy = false,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  footer,
  accessibilityTagsSuffix = '',
  testID,
  focusRef
}: ListItemProps): React.JSX.Element {
  const c = useColors()
  const press = usePressScale({ onPressIn, onPressOut })
  const off = disabled || busy
  // An empty text is no line: a blank second line pushed the title above the icon (the launch
  // sheet's Folder row before a folder is picked).
  const supporting = supportingText === '' ? undefined : supportingText
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${
          accessibilityLabel ?? (supporting === undefined ? title : `${title}, ${supporting}`)
        }${accessibilityTagsSuffix}`}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ selected, disabled: off, busy }}
        disabled={off}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        testID={testID}
        ref={focusRef}
        style={({ pressed }) => ({
          minHeight: supporting === undefined ? size.listItem : size.listItemTwo,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.lg,
          paddingVertical: space.sm,
          paddingHorizontal: space.lg,
          backgroundColor: pressed
            ? withAlpha(c.on, stateLayer.pressed)
            : selected
              ? c.surfHi
              : 'transparent',
          opacity: disabled && !busy ? stateLayer.disabled : 1
        })}
      >
        {leading}
        {icon !== undefined ? (
          <Image
            source={icon}
            accessible={false}
            importantForAccessibility="no"
            style={{ width: size.icon, height: size.icon, tintColor: danger ? c.error : c.onVar }}
          />
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="bodyLarge" tone={danger ? 'error' : 'on'} numberOfLines={1}>
            {title}
          </Text>
          {supporting !== undefined ? (
            <Text
              variant="bodyMedium"
              tone={supportingTone}
              mono={supportingMono}
              numberOfLines={1}
            >
              {supporting}
            </Text>
          ) : null}
          {footer}
        </View>
        {meta !== undefined ? (
          <Text variant="labelSmall" tone="onVar">
            {meta}
          </Text>
        ) : null}
        {trailing}
        {busy ? <ActivityIndicator color={c.onVar} /> : null}
      </Pressable>
    </Animated.View>
  )
}
