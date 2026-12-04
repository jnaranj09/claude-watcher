// The pull-to-refresh indicator (phone-motion D2, D9; canvas `PullIndicator/*`): a `surfHi` disk
// with an `on` arc that grows with the pull, and one line under it that names the state. The arc is
// plain Views (a ring whose borders are transparent except the arc's quarters, turned by progress):
// no SVG library. While Refreshing the arc is a fixed three quarters and spins: the app's one looping animation
// (`motion.guard.test.ts`). Under reduced motion it stays still and the line tells the state.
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
import { shape, size, space } from './tokens'

export type PullIndicatorState = 'pulling' | 'armed' | 'refreshing'

export interface PullIndicatorProps {
  state: PullIndicatorState
  /** How far the pull has come, 0..1 (clamped): 1 is `motion.pullArm`. */
  progress: SharedValue<number>
}

const LINE: Record<PullIndicatorState, string> = {
  pulling: WORDS.pullToRefresh,
  armed: WORDS.releaseToRefresh,
  refreshing: WORDS.refreshing
}

/** One turn of the spin, in ms. Not a `motion` token: nothing else uses it, and the spin is the
 *  phone's only loop. */
const SPIN_MS = 900
const TURN = 360
/** The arc turns half a turn over the pull, so it moves as it grows. */
const PULL_TURN = 180
/** The ring's four borders: a quarter shows once the progress passes its start. While Refreshing
 *  the arc is three quarters whatever the progress: a whole ring would hide the spin. */
const QUARTERS = [0, 0.25, 0.5, 0.75] as const
const REFRESHING_PROGRESS = 0.75

export function PullIndicator({ state, progress }: PullIndicatorProps): React.JSX.Element {
  const c = useColors()
  const reduced = useReducedMotion()
  const spin = useSharedValue(0)

  useEffect(() => {
    if (state !== 'refreshing' || reduced) return undefined
    spin.value = withRepeat(
      withTiming(TURN, { duration: SPIN_MS, easing: Easing.linear }),
      -1,
      false
    )
    return () => {
      cancelAnimation(spin)
      spin.value = 0
    }
  }, [state, reduced, spin])

  const on = c.on
  const refreshing = state === 'refreshing'
  const arc = useAnimatedStyle(() => {
    const p = refreshing ? REFRESHING_PROGRESS : Math.min(1, Math.max(0, progress.value))
    const quarter = (i: 0 | 1 | 2 | 3): string => (p > QUARTERS[i] ? on : 'transparent')
    return {
      borderTopColor: quarter(0),
      borderRightColor: quarter(1),
      borderBottomColor: quarter(2),
      borderLeftColor: quarter(3),
      transform: [{ rotate: `${p * PULL_TURN + spin.value}deg` }]
    }
  })

  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ alignItems: 'center', paddingVertical: space.md, gap: space.xs }}
    >
      <View
        style={{
          width: size.statusIcon,
          height: size.statusIcon,
          borderRadius: shape.full,
          backgroundColor: c.surfHi,
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        <Animated.View
          style={[
            {
              width: size.icon,
              height: size.icon,
              borderRadius: shape.full,
              borderWidth: size.outlineFocus
            },
            arc
          ]}
        />
      </View>
      <Text variant="labelMedium" tone="onVar">
        {LINE[state]}
      </Text>
    </View>
  )
}
