// The one text primitive: an M3 type role in a colour role. `allowFontScaling` is never turned off
// (spec §9: the type scale follows the system font size; lint bans `allowFontScaling={false}`).
import type { ReactNode } from 'react'
import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native'
import { useColors } from './theme'
import { monoFamily, type, type ColorRoles, type TypeName } from './tokens'

export interface TextProps extends Omit<NativeTextProps, 'style' | 'allowFontScaling'> {
  variant?: TypeName
  tone?: keyof ColorRoles
  mono?: boolean
  children?: ReactNode
}

export function Text({
  variant = 'bodyMedium',
  tone = 'on',
  mono = false,
  children,
  ...rest
}: TextProps): React.JSX.Element {
  const colors = useColors()
  return (
    <NativeText
      {...rest}
      style={[type[variant], { color: colors[tone] }, mono ? { fontFamily: monoFamily } : null]}
    >
      {children}
    </NativeText>
  )
}
