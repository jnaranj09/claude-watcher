// The one text primitive: an M3 type role in a colour role. `allowFontScaling` is never turned off
// (spec §9: the type scale follows the system font size; lint bans `allowFontScaling={false}`).
import type { ComponentRef, ReactNode, Ref } from 'react'
import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native'
import { useColors } from './theme'
import { monoFamily, type, type ColorRoles, type TypeName } from './tokens'

export interface TextProps extends Omit<NativeTextProps, 'style' | 'allowFontScaling'> {
  variant?: TypeName
  tone?: keyof ColorRoles
  mono?: boolean
  /** For lines that wrap in a column that hugs the right edge. */
  align?: 'right'
  children?: ReactNode
  /** A handle to the text, for a screen that moves TalkBack focus to it. */
  ref?: Ref<ComponentRef<typeof NativeText>>
}

export function Text({
  variant = 'bodyMedium',
  tone = 'on',
  mono = false,
  align,
  children,
  ...rest
}: TextProps): React.JSX.Element {
  const colors = useColors()
  return (
    <NativeText
      {...rest}
      style={[
        type[variant],
        { color: colors[tone] },
        mono ? { fontFamily: monoFamily } : null,
        align === undefined ? null : { textAlign: align }
      ]}
    >
      {children}
    </NativeText>
  )
}
