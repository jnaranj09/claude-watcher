// Screen transitions (phone-motion D7). `screenKey` names the screen App shows; `slideDirection`
// turns two keys into the motion between them; the entering builders and the one exit give the
// `Animated.View` its `entering` / `exiting`. The pure parts have no Reanimated in them.
import { FadeIn, FadeOut, SlideInLeft, SlideInRight } from 'react-native-reanimated'
import type { ConnectionState } from '../connection/state'
import { motion } from '../ui/tokens'
import type { ConnectionView } from './connectionNotice'
import type { Route } from './navStore'

export type SlideDirection = 'forward' | 'back' | 'fade'

/** `pairing`, `page:<state>` for a connection page (`StateScreen`; two pages differ by state, so a swap
 *  crossfades), else the route (`terminal:<id>` per terminal). */
export function screenKey(state: ConnectionState, page: ConnectionView, route: Route): string {
  if (state === 'notPaired') return 'pairing'
  if (page.kind === 'page') return `page:${state}`
  return route.name === 'terminal' ? `terminal:${route.terminalId}` : route.name
}

const isPlace = (key: string): boolean => key !== 'pairing' && !key.startsWith('page:')

/** A page swap is a state change, not a place change (fade); going to the list is back; every other
 *  move is forward, a same-depth one included (Past sessions to a terminal). */
export function slideDirection(prev: string, next: string): SlideDirection {
  if (!isPlace(prev) || !isPlace(next)) return 'fade'
  return next === 'list' ? 'back' : 'forward'
}

const { damping, stiffness, mass } = motion.springSettle
// The builder takes a number (1 = clamp); `motion.springSettle.overshootClamping` is the boolean form.
const clamp = motion.springSettle.overshootClamping ? 1 : 0

// Built once: Reanimated registers `exiting` again whenever the prop's identity changes.
const settle = {
  forward: SlideInRight.springify()
    .damping(damping)
    .stiffness(stiffness)
    .mass(mass)
    .overshootClamping(clamp),
  back: SlideInLeft.springify()
    .damping(damping)
    .stiffness(stiffness)
    .mass(mass)
    .overshootClamping(clamp),
  fade: FadeIn.duration(motion.exit)
}

/** The new screen comes in: from the right going forward, from the left going back, else a fade.
 *  The spring never overshoots a screen (D1). */
export function screenEntering(
  direction: SlideDirection
): typeof settle.forward | typeof settle.fade {
  return settle[direction]
}

/** Every screen leaves with the same fade: Reanimated reads `exiting` from the old view's last
 *  props, before the next screen is known, so a directional exit would collide with the entrance. */
export const screenExiting = FadeOut.duration(motion.exit)
