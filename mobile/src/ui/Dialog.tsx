// A modal: `dialog` (centred) or `sheet` (from the bottom, over the list). The system back gesture
// closes it (`onRequestClose`, the plain Android back; predictive back stays off,
// `.claude/rules/mobile-design.md`); the scrim does too. Actions are `Button`s the screen passes in.
import type { ReactNode } from 'react'
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space } from './tokens'

export interface DialogProps {
  visible: boolean
  title: string
  onDismiss: () => void
  variant?: 'dialog' | 'sheet'
  children?: ReactNode
  actions?: ReactNode
}

export function Dialog({
  visible,
  title,
  onDismiss,
  variant = 'dialog',
  children,
  actions
}: DialogProps): React.JSX.Element {
  const c = useColors()
  const sheet = variant === 'sheet'
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onDismiss}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, justifyContent: sheet ? 'flex-end' : 'center', backgroundColor: c.scrim }}
      >
        {/* The scrim: a second way out of the modal; TalkBack uses the back gesture instead. */}
        <Pressable
          importantForAccessibility="no"
          accessible={false}
          onPress={onDismiss}
          style={{ flex: 1, position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
        />
        <View
          accessibilityViewIsModal
          accessibilityLabel={title}
          style={{
            backgroundColor: sheet ? c.surfLo : c.surfHi,
            borderTopLeftRadius: shape.xl,
            borderTopRightRadius: shape.xl,
            borderBottomLeftRadius: sheet ? 0 : shape.xl,
            borderBottomRightRadius: sheet ? 0 : shape.xl,
            marginHorizontal: sheet ? 0 : space.xxl,
            maxHeight: '90%',
            padding: space.xxl,
            gap: space.lg
          }}
        >
          {sheet ? (
            <View
              style={{
                alignSelf: 'center',
                width: size.handle,
                height: size.handleHeight,
                borderRadius: shape.full,
                backgroundColor: c.outline
              }}
            />
          ) : null}
          <Text variant="titleLarge" accessibilityRole="header">
            {title}
          </Text>
          {/* The ScrollView clips its children. A field's width is a fractional px count, and
              Android rounding cut the last column of its right border. The inset (cancelled by
              the negative margin, so content still lines up with the title) keeps the border
              and its 2 dp error/focus outline inside the clip. */}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, marginHorizontal: -size.outlineFocus }}
            contentContainerStyle={{ gap: space.md, paddingHorizontal: size.outlineFocus }}
          >
            {children}
          </ScrollView>
          {actions !== undefined ? (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
              {actions}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
