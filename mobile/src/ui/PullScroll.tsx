// One pull-to-refresh for every list (phone-motion D2, D2b): an animated scroll view, a Gesture
// Handler pan beside its native scroll, the `PullIndicator` above the content, and the `pullModel`
// machine. The gesture only feeds events; this component runs each effect the machine returns once
// (`tick` → a light haptic, `resync` → `onRefresh`, `showBanner`/`clearBanner` →
// `onFailedChange`). The screen owns its Banner and bumps `reset` when a snapshot lands.
// The indicator's box grows in the layout, so every child below it moves each frame of a pull:
// `onMovingChange` tells the screen, which turns off its children's layout animations meanwhile.
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref
} from 'react'
import type { StyleProp, ViewStyle } from 'react-native'
import { Gesture, GestureDetector, LegacyScrollView } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import {
  PULL_IDLE,
  pull,
  type PullEffect,
  type PullEvent,
  type PullState
} from '../screens/pullModel'
import { pullArmed } from './haptics'
import { PullIndicator, type PullIndicatorState } from './PullIndicator'
import { motion, size, space, type } from './tokens'

export interface PullScrollHandle {
  /** The screen's Banner `Try again`: the machine's `tryAgain` (Failed → Refreshing). */
  tryAgain(): void
}

export interface PullScrollProps {
  /** Runs on an armed release (and on `tryAgain`); a rejection is a failed refresh. */
  onRefresh(): Promise<void>
  /** Shows the indicator at rest in Refreshing with no pull (a first load). */
  busy?: boolean
  /** A counter the screen bumps when a snapshot lands: it ends a failed refresh. */
  reset?: number
  /** Called with true when a refresh fails and false when that failure clears. */
  onFailedChange?(failed: boolean): void
  /** Called with true when the indicator's box starts to push the content down and false once it
   *  has sprung back to 0. A child with a layout animation must not run it meanwhile: it would
   *  chase each frame's new place on its own spring and trail behind the indicator. */
  onMovingChange?(moving: boolean): void
  contentContainerStyle?: StyleProp<ViewStyle>
  children: ReactNode
  testID?: string
  ref?: Ref<PullScrollHandle>
}

/** The indicator block's height at rest: its vertical padding, the disk, the gap and one line. */
const REST_HEIGHT = space.md + size.statusIcon + space.xs + type.labelMedium.lineHeight + space.md

/** The finger's distance, rubber-banded past `pullArm` so it never passes `pullMax`. */
function rubberBand(distance: number): number {
  'worklet'
  if (distance <= motion.pullArm) return distance
  const room = motion.pullMax - motion.pullArm
  const past = distance - motion.pullArm
  return motion.pullArm + (room * past) / (past + room)
}

const AnimatedScrollView = Animated.createAnimatedComponent(LegacyScrollView)

interface EffectProps {
  onRefresh(): Promise<void>
  onFailedChange?: ((failed: boolean) => void) | undefined
}

/** One effect of the machine, run once, never inside a state updater (React may call one twice). */
function runEffect(effect: PullEffect, dispatch: (e: PullEvent) => void, props: EffectProps): void {
  switch (effect) {
    case 'tick':
      pullArmed()
      return
    case 'resync':
      // A sync throw is a rejection too; the result of an unmounted PullScroll is dropped by
      // `dispatch` (its `live` ref).
      // `Refreshing` stays at least `motion.refreshMin`: over a fast link the snapshot lands in a few
      // ms and the indicator would vanish the moment the finger lifts.
      {
        const started = Date.now()
        const end = (event: PullEvent): void => {
          const left = motion.refreshMin - (Date.now() - started)
          if (left > 0) setTimeout(() => dispatch(event), left)
          else dispatch(event)
        }
        new Promise<void>((resolve) => resolve(props.onRefresh())).then(
          () => end({ type: 'done' }),
          () => end({ type: 'failed' })
        )
      }
      return
    case 'showBanner':
      props.onFailedChange?.(true)
      return
    case 'clearBanner':
      props.onFailedChange?.(false)
      return
  }
}

function shownKind(state: PullState, busy: boolean): PullIndicatorState | null {
  if (state.kind === 'pulling' || state.kind === 'armed' || state.kind === 'refreshing') {
    return state.kind
  }
  return busy ? 'refreshing' : null
}

export function PullScroll({
  onRefresh,
  busy = false,
  reset,
  onFailedChange,
  onMovingChange,
  contentContainerStyle,
  children,
  testID,
  ref
}: PullScrollProps): React.JSX.Element {
  const [state, setState] = useState<PullState>(PULL_IDLE)
  const stateRef = useRef<PullState>(PULL_IDLE)
  const live = useRef(true)
  const props = useRef({ onRefresh, onFailedChange })
  useEffect(() => {
    props.current = { onRefresh, onFailedChange }
  })
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  const dispatch = useCallback(function dispatchPull(event: PullEvent): void {
    if (!live.current) return
    const result = pull(stateRef.current, event)
    stateRef.current = result.state
    setState(result.state)
    for (const effect of result.effects) runEffect(effect, dispatchPull, props.current)
  }, [])

  useImperativeHandle(ref, () => ({ tryAgain: () => dispatch({ type: 'tryAgain' }) }), [dispatch])

  const lastReset = useRef(reset)
  useEffect(() => {
    if (lastReset.current === reset) return
    lastReset.current = reset
    dispatch({ type: 'snapshot' })
  }, [reset, dispatch])

  // The scroll offset, the drag's start once the list is at the top, the indicator's height,
  // whether the finger drives that height (not while a refresh holds it at rest), and whether this
  // gesture has become a pull (only then does a frame cross to the React Native thread).
  const offset = useSharedValue(0)
  const base = useSharedValue(0)
  const height = useSharedValue(0)
  const follow = useSharedValue(true)
  const active = useSharedValue(false)
  const scrollRef = useRef(null)

  // The indicator stays drawn, in its last state, until its box has sprung back to 0.
  const kind = shownKind(state, busy)
  const [last, setLast] = useState<PullIndicatorState | null>(kind)
  if (kind !== null && kind !== last) setLast(kind)
  const shown = kind ?? last
  const kindRef = useRef(kind)
  const clearLast = useCallback(() => {
    if (kindRef.current === null) setLast(null)
  }, [])
  useEffect(() => {
    kindRef.current = kind
    follow.value = state.kind !== 'refreshing'
    if (kind === 'pulling' || kind === 'armed') return
    if (kind === 'refreshing') {
      height.value = withSpring(REST_HEIGHT, motion.springSnappy)
      return
    }
    height.value = withSpring(0, motion.springSnappy, (finished) => {
      if (finished === true) scheduleOnRN(clearLast)
    })
  }, [kind, state.kind, follow, height, clearLast])

  const onScroll = useAnimatedScrollHandler((e) => {
    offset.value = e.contentOffset.y
  })

  // A pull starts in Pulling whatever its distance (the table), so a first frame already past
  // `pullArm` is fed twice: it starts the pull, then arms it.
  const sendDrag = useCallback(
    (distance: number, atTop: boolean) => {
      const kindNow = (): PullState['kind'] => stateRef.current.kind
      const from = kindNow()
      dispatch({ type: 'drag', distance, atTop })
      if (from !== 'pulling' && kindNow() === 'pulling') {
        dispatch({ type: 'drag', distance, atTop })
      }
    },
    [dispatch]
  )
  const sendRelease = useCallback(() => dispatch({ type: 'release' }), [dispatch])

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .simultaneousWithExternalGesture(scrollRef)
        .cancelsTouchesInView(true)
        .onStart(() => {
          base.value = 0
          active.value = false
        })
        .onUpdate((e) => {
          // While the list is scrolled down the pull waits: it counts from where the top was
          // reached.
          const atTop = offset.value <= 0
          if (!atTop) base.value = e.translationY
          const distance = Math.max(0, e.translationY - base.value)
          if (atTop && distance > 0) active.value = true
          if (!active.value) return
          if (atTop && follow.value) height.value = rubberBand(distance)
          scheduleOnRN(sendDrag, distance, atTop)
        })
        .onFinalize(() => {
          if (!active.value) return
          active.value = false
          scheduleOnRN(sendRelease)
        }),
    [base, offset, follow, height, active, sendDrag, sendRelease]
  )

  // The box is open from the first state the pull shows until it has sprung back (`last` clears).
  const moving = shown !== null
  const movingChange = useRef(onMovingChange)
  useEffect(() => {
    movingChange.current = onMovingChange
  })
  useEffect(() => {
    movingChange.current?.(moving)
  }, [moving])

  const progress = useDerivedValue(() => Math.min(1, height.value / motion.pullArm))
  // The spring back (`motion.springSnappy`) passes 0 for a few frames. A negative height is no
  // height to the layout: the box took its content's height, and the indicator and the list jumped
  // back to the Refreshing place after the pull (device pass).
  const indicatorStyle = useAnimatedStyle(() => ({ height: Math.max(0, height.value) }))

  return (
    <GestureDetector gesture={pan}>
      <AnimatedScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        {...(contentContainerStyle === undefined ? {} : { contentContainerStyle })}
        {...(testID === undefined ? {} : { testID })}
      >
        <Animated.View style={[{ overflow: 'hidden', justifyContent: 'flex-end' }, indicatorStyle]}>
          {shown === null ? null : <PullIndicator state={shown} progress={progress} />}
        </Animated.View>
        {children}
      </AnimatedScrollView>
    </GestureDetector>
  )
}
