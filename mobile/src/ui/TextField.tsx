// An outlined M3 text field: a label above, a 56 dp field, helper or error text below. The label is
// also the TalkBack name. Never a bare `TextInput` in a screen (mobile-design.md).
import { TextInput, View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space, type } from './tokens'

export interface TextFieldProps {
  label: string
  value: string
  onChangeText: (text: string) => void
  placeholder?: string
  helper?: string
  error?: string
  disabled?: boolean
  autoFocus?: boolean
  testID?: string
}

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  helper,
  error,
  disabled = false,
  autoFocus = false,
  testID
}: TextFieldProps): React.JSX.Element {
  const c = useColors()
  const note = error ?? helper
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="labelMedium" tone={error === undefined ? 'onVar' : 'error'}>
        {label}
      </Text>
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
        testID={testID}
        style={{
          minHeight: size.field,
          paddingHorizontal: space.lg,
          borderRadius: shape.sm,
          borderWidth: error === undefined ? size.hairline : size.outlineFocus,
          borderColor: error === undefined ? c.outline : c.error,
          ...type.bodyLarge,
          color: c.on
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
