// Screen transitions (phone-motion D7). `screenKey` names the screen App shows; `slideDirection`
// turns two keys into the motion between them; the two builders give the `Animated.View` its
// `entering` / `exiting`. The pure parts have no Reanimated in them.
import {
  FadeIn,
  FadeOut,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight
} from 'react-native-reanimated'
import type { ConnectionState } from '../connection/state'
import { motion } from '../ui/tokens'
import type { ConnectionView } from './connectionNotice'
import type { Route } from './navStore'

export type SlideDirection = 'forward' | 'back' | 'fade'

/** `pairing`, `page:<kind>` for a connection page, else the route (`terminal:<id>` per terminal). */
export function screenKey(state: ConnectionState, page: ConnectionView, route: Route): string {
  if (state === 'notPaired') return 'pairing'
  if (page.kind === 'page') return `page:${page.kind}`
  return route.name === 'terminal' ? `terminal:${route.terminalId}` : route.name
}

const isPlace = (key: string): boolean => !(key === 'pairing' || key.startsWith('page:'))

/** A page swap is a state change, not a place change (fade); going to the list is back; every other
 *  move is forward, a same-depth one included (Past sessions to a terminal). */
export function slideDirection(prev: string, next: string): SlideDirection {
  if (!isPlace(prev) || !isPlace(next)) return 'fade'
  return next === 'list' ? 'back' : 'forward'
}

const { damping, stiffness, mass } = motion.springSettle

/** The new screen comes in: from the right going forward, from the left going back, else a fade. */
export function screenEntering(direction: SlideDirection): unknown {
  if (direction === 'forward')
    return SlideInRight.springify().damping(damping).stiffness(stiffness).mass(mass)
  if (direction === 'back')
    return SlideInLeft.springify().damping(damping).stiffness(stiffness).mass(mass)
  return FadeIn.duration(motion.exit)
}

/** The leaving screen goes out by what IT is: Reanimated reads `exiting` from the old view's last
 *  props, before the next screen is known. The list leaves to the left (it is only ever left going
 *  deeper), a deeper screen to the right (it is mostly left going back), a page or pairing fades. */
export function screenExiting(key: string): unknown {
  if (!isPlace(key)) return FadeOut.duration(motion.exit)
  const out = key === 'list' ? SlideOutLeft : SlideOutRight
  return out.duration(motion.exit)
}
