// The message box (owner's mockups, 2026-12-23): one rounded box with the text on top and the
// action buttons bottom right. The text grows to `maxRows` rows and no higher than
// `maxTextHeight`, then scrolls. With `note` the box says that line in place of the field. The
// text is SENSITIVE: never log it.
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { Text } from './Text'
import { TextField } from './TextField'
import { useColors } from './theme'
import { shape, size, space } from './tokens'

export interface MessageBoxProps {
  /** The hint and the TalkBack name. */
  label: string
  value: string
  onChangeText: (text: string) => void
  maxRows: number
  /** A second limit on the text's height. One row always shows. */
  maxTextHeight?: number | undefined
  /** Why the box takes no typing now. */
  note?: { text: string; tone: 'needsInk' } | undefined
  /** `ActionButton`s. */
  actions: ReactNode
  testID?: string
}

export function MessageBox({
  label,
  value,
  onChangeText,
  maxRows,
  maxTextHeight,
  note,
  actions,
  testID
}: MessageBoxProps): React.JSX.Element {
  const c = useColors()
  return (
    <View
      testID={testID}
      style={{
        borderRadius: shape.xl,
        borderWidth: size.hairline,
        borderColor: c.outlineVar,
        backgroundColor: c.surf,
        paddingTop: space.lg,
        paddingRight: space.sm,
        paddingBottom: space.xs,
        paddingLeft: space.xl
      }}
    >
      <View style={{ paddingRight: space.md }}>
        {note === undefined ? (
          <TextField
            bare
            label={label}
            value={value}
            onChangeText={onChangeText}
            maxRows={maxRows}
            {...(maxTextHeight === undefined ? {} : { maxHeight: maxTextHeight })}
          />
        ) : (
          <Text variant="bodyLarge" tone={note.tone}>
            {note.text}
          </Text>
        )}
      </View>
      {/* The field's target reaches under this row: only the buttons take touches here. */}
      <View
        testID={testID === undefined ? undefined : `${testID}-actions`}
        pointerEvents="box-none"
        style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}
      >
        {actions}
      </View>
    </View>
  )
}
