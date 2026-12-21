// An empty body: a 48 dp line icon (tinted `onVar`) and one line (and an optional action under
// it), for a list with nothing to show (the Idle moon) and the desktop not answering (a crossed-out
// desktop). It fills the space it is given and centres, the same box as `StatePage`, and rises in
// once (`FadeInDown`, no loop). The icon is decorative (`accessible={false}`): the line under it
// is what TalkBack reads.
// The art is PNG at 1x/2x/3x (`assets/icons/`, drawn white, tinted here), so no vector library.
import { Image } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import idlePng from '../../assets/icons/empty-idle.png'
import noAnswerPng from '../../assets/icons/empty-no-answer.png'
import { Text } from './Text'
import { useColors } from './theme'
import { motion, size, space } from './tokens'

const ICONS = { idle: idlePng, noAnswer: noAnswerPng }

export type EmptyIcon = keyof typeof ICONS

export function EmptyState({
  icon,
  text,
  action
}: {
  icon: EmptyIcon
  text: string
  /** Optional control under the line (the Chat view's `Terminal` button). */
  action?: React.ReactNode
}): React.JSX.Element {
  const c = useColors()
  return (
    <Animated.View
      entering={FadeInDown.springify()
        .damping(motion.spring.damping)
        .stiffness(motion.spring.stiffness)
        .mass(motion.spring.mass)}
      style={{
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        gap: space.lg,
        padding: space.xxxl
      }}
    >
      <Image
        source={ICONS[icon]}
        accessible={false}
        importantForAccessibility="no"
        style={{ width: size.emptyIcon, height: size.emptyIcon, tintColor: c.onVar }}
      />
      <Text variant="bodyMedium" tone="onVar">
        {text}
      </Text>
      {action}
    </Animated.View>
  )
}
