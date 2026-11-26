// An empty body: a 48 dp line icon (tinted `onVar`) and one line. For a list with nothing to show
// (the Idle moon) and the desktop not answering (a crossed-out desktop), and a sheet with nothing
// to pick. The icon is decorative (`accessible={false}`): the line under it is what TalkBack reads.
// The art is PNG at 1x/2x/3x (`assets/icons/`, drawn white, tinted here), so no vector library.
import { Image, View } from 'react-native'
import idlePng from '../../assets/icons/empty-idle.png'
import noAnswerPng from '../../assets/icons/empty-no-answer.png'
import { Text } from './Text'
import { useColors } from './theme'
import { size, space } from './tokens'

const ICONS = { idle: idlePng, noAnswer: noAnswerPng }

export type EmptyIcon = keyof typeof ICONS

export function EmptyState({ icon, text }: { icon: EmptyIcon; text: string }): React.JSX.Element {
  const c = useColors()
  return (
    <View style={{ alignItems: 'center', gap: space.lg, padding: space.xxxl }}>
      <Image
        source={ICONS[icon]}
        accessible={false}
        importantForAccessibility="no"
        style={{ width: size.emptyIcon, height: size.emptyIcon, tintColor: c.onVar }}
      />
      <Text variant="bodyMedium" tone="onVar">
        {text}
      </Text>
    </View>
  )
}
