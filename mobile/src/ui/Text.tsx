// The one text primitive: an M3 type role in a colour role. `allowFontScaling` is never turned off
// (spec §9: the type scale follows the system font size; lint bans `allowFontScaling={false}`).
import type { ComponentRef, ReactNode, Ref } from 'react'
import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native'
import { useColors } from './theme'
import { monoFamily, space, type, type ColorRoles, type TypeName } from './tokens'

export interface TextProps extends Omit<NativeTextProps, 'style' | 'allowFontScaling'> {
  variant?: TypeName
  tone?: keyof ColorRoles
  mono?: boolean
  /** For lines that wrap in a column that hugs the right edge. */
  align?: 'right'
  /** For a text in a box that is only as wide as the text: a small space at the end as slack. Android
   *  rounds the measured width of a line with a `lineHeight`, and without slack it now and then breaks
   *  the last word off or keeps an empty second line (measured: 15 of 300 short phrases, 0 with it;
   *  padding mends only the drawn line, not the height). */
  hug?: boolean
  children?: ReactNode
  /** A handle to the text, for a screen that moves TalkBack focus to it. */
  ref?: Ref<ComponentRef<typeof NativeText>>
}

const SLACK = { fontSize: space.xs }

export function Text({
  variant = 'bodyMedium',
  tone = 'on',
  mono = false,
  align,
  hug = false,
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
      {hug ? (
        <>
          {children}
          <NativeText style={SLACK}> </NativeText>
        </>
      ) : (
        children
      )}
    </NativeText>
  )
}
