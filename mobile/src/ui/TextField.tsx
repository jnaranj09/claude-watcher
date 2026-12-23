// An outlined M3 text field: a label above, a 56 dp field, helper or error text below. With
// `maxRows` the field wraps, grows to that many rows (and no higher than `maxHeight`), then
// scrolls; a row is as high as the platform lays out a hidden line of the same type, since Android
// does not scale large text linearly. The label is also the TalkBack name. `bare` is the field
// inside a box that draws its own frame (`MessageBox`). Never a bare `TextInput` in a screen
// (mobile-design.md).
import { useEffect, useState } from 'react'
import { TextInput, useWindowDimensions, View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space, touch, type } from './tokens'

export interface TextFieldProps {
  label: string
  value: string
  onChangeText: (text: string) => void
  placeholder?: string
  helper?: string
  error?: string
  disabled?: boolean
  autoFocus?: boolean
  /** Wrap and grow to this many rows; the keyboard's action key then types a line break. */
  maxRows?: number
  /** With `maxRows`: a second limit on the height. One row always shows. */
  maxHeight?: number
  /** With `maxRows`: the height of the field with one row, for what stands beside it. */
  onOneRowHeight?: (height: number) => void
  testID?: string
  /** No label row and no frame: the label is the placeholder. It takes the room of its rows only,
   *  and reaches a touch target by padding that its margins give back. `helper`, `error` and
   *  `onOneRowHeight` do not apply. */
  bare?: boolean
}

/** The height of one row of `bodyLarge` as the platform lays it out, and the hidden line that
 *  measures it. */
function useRowHeight(): { row: number; probe: React.JSX.Element } {
  const { fontScale } = useWindowDimensions()
  const [measured, setMeasured] = useState<number | null>(null)
  const probe = (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', opacity: 0 }}
    >
      <Text variant="bodyLarge" onLayout={(e) => setMeasured(e.nativeEvent.layout.height)}>
        {' '}
      </Text>
    </View>
  )
  // The estimate holds only until the hidden line is laid out.
  return { row: measured ?? type.bodyLarge.lineHeight * fontScale, probe }
}

function BareField({
  label,
  value,
  onChangeText,
  placeholder = label,
  disabled = false,
  autoFocus = false,
  maxRows = 1,
  maxHeight = Infinity,
  testID
}: TextFieldProps): React.JSX.Element {
  const c = useColors()
  const { row, probe } = useRowHeight()
  const pad = Math.max(0, (touch.min - row) / 2)
  const text = Math.max(row, Math.min(maxRows * row, maxHeight))
  const padded = 2 * pad
  return (
    <View style={{ marginVertical: -pad }}>
      {probe}
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.onVar}
        editable={!disabled}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        multiline
        submitBehavior="newline"
        underlineColorAndroid="transparent"
        testID={testID}
        style={{
          minHeight: row + padded,
          maxHeight: text + padded,
          paddingVertical: pad,
          paddingHorizontal: space.none,
          textAlignVertical: 'top',
          ...type.bodyLarge,
          color: c.on
        }}
      />
    </View>
  )
}

export function TextField(props: TextFieldProps): React.JSX.Element {
  return props.bare === true ? <BareField {...props} /> : <FramedField {...props} />
}

function FramedField({
  label,
  value,
  onChangeText,
  placeholder,
  helper,
  error,
  disabled = false,
  autoFocus = false,
  maxRows,
  maxHeight = Infinity,
  onOneRowHeight,
  testID
}: TextFieldProps): React.JSX.Element {
  const c = useColors()
  const { row, probe } = useRowHeight()
  const frame = 2 * space.lg + 2 * (error === undefined ? size.hairline : size.outlineFocus)
  const oneRow = Math.max(size.field, row + frame)
  useEffect(() => onOneRowHeight?.(oneRow), [oneRow, onOneRowHeight])
  const rows =
    maxRows === undefined
      ? null
      : {
          paddingVertical: space.lg,
          maxHeight: Math.max(oneRow, Math.min(maxRows * row + frame, maxHeight))
        }
  const note = error ?? helper
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="labelMedium" tone={error === undefined ? 'onVar' : 'error'}>
        {label}
      </Text>
      {rows === null ? null : probe}
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.onVar}
        editable={!disabled}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        {...(rows === null ? {} : { multiline: true, submitBehavior: 'newline' as const })}
        testID={testID}
        style={{
          minHeight: size.field,
          paddingHorizontal: space.lg,
          borderRadius: shape.sm,
          borderWidth: error === undefined ? size.hairline : size.outlineFocus,
          borderColor: error === undefined ? c.outline : c.error,
          ...type.bodyLarge,
          color: c.on,
          ...rows
        }}
      />
      {note !== undefined ? (
        <Text variant="bodySmall" tone={error === undefined ? 'onVar' : 'error'}>
          {note}
        </Text>
      ) : null}
    </View>
  )
}
