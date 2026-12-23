// claude's three activity dots (ADR 0007): they jump only for `moving`, which the phone has proof
// of, and stand faded otherwise. One shared value drives the group, so it is the one loop to
// cancel. Under reduced motion `moving` is still dots that are not faded. `line` says how long
// nothing new showed; it is a sibling of the named group, so TalkBack reads both.
import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue
} from 'react-native-reanimated'
import { WORDS } from '../copy'
import { Text } from './Text'
import { useColors } from './theme'
import { motion, shape, size, space, stateLayer } from './tokens'

export interface ActivityDotsProps {
  state: 'moving' | 'quiet' | 'unknown'
  line: string | null
}

const DOTS = [0, 1, 2] as const
/** Shares of the cycle: a dot is at the top of its jump at `PEAK` and back down at `LANDED`. */
const PEAK = 0.3
const LANDED = 0.6

/** 0 at rest, 1 at the top, eased both ways. */
function lift(phase: number): number {
  'worklet'
  const u = phase < PEAK ? phase / PEAK : Math.max(0, (LANDED - phase) / (LANDED - PEAK))
  return u * u * (3 - 2 * u)
}

interface DotProps {
  index: number
  phase: SharedValue<number>
  animate: boolean
  faded: boolean
}

function Dot({ index, phase, animate, faded }: DotProps): React.JSX.Element {
  const c = useColors()
  // Every branch writes the same keys: a key a later style drops would keep its last value.
  const style = useAnimatedStyle(() => {
    const own = (phase.value - (index * motion.dotStagger) / motion.dotCycle + 1) % 1
    const up = animate ? lift(own) : 0
    const still = faded ? stateLayer.disabled : 1
    return {
      opacity: animate ? motion.dotLow + (1 - motion.dotLow) * up : still,
      transform: [{ translateY: -motion.dotRise * up }]
    }
  })
  return (
    <Animated.View
      style={[
        { width: size.dot, height: size.dot, borderRadius: shape.full, backgroundColor: c.onVar },
        style
      ]}
    />
  )
}

export function ActivityDots({ state, line }: ActivityDotsProps): React.JSX.Element {
  const reduced = useReducedMotion()
  const animate = state === 'moving' && !reduced
  const phase = useSharedValue(0)

  useEffect(() => {
    if (!animate) return undefined
    phase.value = withRepeat(
      withTiming(1, { duration: motion.dotCycle, easing: Easing.linear }),
      -1,
      false
    )
    return () => {
      cancelAnimation(phase)
      phase.value = 0
    }
  }, [animate, phase])

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View
        accessible
        accessibilityLabel={WORDS.claudeWorking}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          height: size.actionIcon,
          gap: size.dotGap
        }}
      >
        {DOTS.map((index) => (
          <Dot
            key={index}
            index={index}
            phase={phase}
            animate={animate}
            faded={state !== 'moving'}
          />
        ))}
      </View>
      {line === null ? null : (
        <View style={{ flexShrink: 1 }}>
          <Text variant="bodySmall" tone="onVar" hug>
            {line}
          </Text>
        </View>
      )}
    </View>
  )
}
