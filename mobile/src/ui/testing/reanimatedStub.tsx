// `react-native-reanimated` for Vitest (aliased in vitest.config.mts). No worklets, no UI thread:
// animations are records a test finishes by hand.
//
// API:
//   Animated.View / Animated.ScrollView (also the default export's members)
//                        host elements ('Animated.View' / 'Animated.ScrollView') that keep every
//                        prop, `entering`, `exiting` and `layout` included. Each mount and unmount
//                        is pushed to `mountLog` as { key, event }; key is the `testID` prop
//                        (else `nativeID`, else ''). Wrap renders in `act` so effects run.
//   mountLog             { key, event: 'mount' | 'unmount' }[]
//   FadeInDown, FadeOut, LinearTransition, FadeIn, SlideInRight/Left, SlideOutLeft/Right (and any other builder via `builder(name)`)
//                        immutable chainable records { name, calls: [method, args][] }: any method
//                        (`.duration(180)`, `.springify()`, `.delay(40)`) returns a new record with
//                        the call appended.
//   withSpring / withTiming / withRepeat
//                        return their target value at once and push { fn, args, callback } to
//                        `animationCalls`; the completion callback is the last function argument.
//   finishAnimations()   calls each pending completion callback with `true` (finished), then
//                        empties the pending list (`animationCalls` keeps the history).
//   setReducedMotion(b)  feeds `useReducedMotion()`; re-render to see it.
//   useAnimatedScrollHandler(h)  returns (offset) => h.onScroll({ contentOffset: { x: 0, y: offset } })
//                        (h is the handler function or { onScroll }).
//   useSharedValue(v)    a stable plain { value }.
//   useAnimatedStyle(fn) the style fn() returns on this render.
//   LayoutAnimationConfig  host that keeps its props (`skipEntering`, `skipExiting`).
//   createAnimatedComponent(C)  (added for PullScroll; also on the default export) a component that renders C with every prop;
//                        mounts are logged like Animated.View's.
//   Easing               (added for PullIndicator) `linear` as a plain function of t; (added for the
//                        list's exit, D4) `ease` the same, and `in(f)` returns f.
//   withSequence(...a)   (added for the list's Needs-you pop, D4) returns its last step at once and
//                        pushes { fn: 'withSequence', args: steps } to `animationCalls` (each step
//                        a `withSpring`/`withTiming` already recorded, so its value is the target).
//   reset()              clears mountLog, animationCalls, the pending list and reduced motion.
import { createElement, useEffect, useRef, type ReactElement, type ReactNode } from 'react'

type Props = Record<string, unknown> & { children?: ReactNode }

export const mountLog: { key: string; event: 'mount' | 'unmount' }[] = []
export const animationCalls: { fn: string; args: unknown[]; callback: unknown }[] = []
let pending: ((finished: boolean) => void)[] = []
let reducedMotion = false

function keyOf(props: Props): string {
  const key = props.testID ?? props.nativeID
  return typeof key === 'string' ? key : ''
}

function animatedHost(name: string): (props: Props) => ReactElement {
  return function AnimatedHost(props) {
    const key = keyOf(props)
    useEffect(() => {
      mountLog.push({ key, event: 'mount' })
      return () => {
        mountLog.push({ key, event: 'unmount' })
      }
    }, [key])
    return createElement(name, props, props.children)
  }
}

const AnimatedView = animatedHost('Animated.View')
const AnimatedScrollView = animatedHost('Animated.ScrollView')

const Animated = {
  View: AnimatedView,
  ScrollView: AnimatedScrollView,
  createAnimatedComponent
}
export default Animated
export { Animated, AnimatedView as View, AnimatedScrollView as ScrollView }

type BuilderMethod = (...args: unknown[]) => Builder

/** The methods the app uses are typed; any other method works at run time the same way. */
export interface Builder {
  name: string
  calls: [string, unknown[]][]
  duration: BuilderMethod
  delay: BuilderMethod
  springify: BuilderMethod
  damping: BuilderMethod
  stiffness: BuilderMethod
  mass: BuilderMethod
  easing: BuilderMethod
  reduceMotion: BuilderMethod
  withCallback: BuilderMethod
  withInitialValues: BuilderMethod
}

export function builder(name: string, calls: [string, unknown[]][] = []): Builder {
  return new Proxy({ name, calls } as Builder, {
    get(target, prop: string) {
      if (prop === 'name' || prop === 'calls') return target[prop]
      return (...args: unknown[]) => builder(name, [...calls, [prop, args]])
    }
  })
}

export const FadeInDown = builder('FadeInDown')
export const FadeOut = builder('FadeOut')
export const LinearTransition = builder('LinearTransition')
// Screen transitions (D7): the entering and exiting builders App's screen wrapper uses.
export const FadeIn = builder('FadeIn')
export const SlideInRight = builder('SlideInRight')
export const SlideInLeft = builder('SlideInLeft')
export const SlideOutLeft = builder('SlideOutLeft')
export const SlideOutRight = builder('SlideOutRight')

function record<T>(fn: string, target: T, args: unknown[]): T {
  const callback = [...args].reverse().find((a) => typeof a === 'function')
  animationCalls.push({ fn, args, callback })
  if (typeof callback === 'function') pending.push(callback as (finished: boolean) => void)
  return target
}

export function withSpring<T>(to: T, ...rest: unknown[]): T {
  return record('withSpring', to, [to, ...rest])
}
export function withTiming<T>(to: T, ...rest: unknown[]): T {
  return record('withTiming', to, [to, ...rest])
}
export function withRepeat<T>(animation: T, ...rest: unknown[]): T {
  return record('withRepeat', animation, [animation, ...rest])
}

export function withSequence<T>(...steps: T[]): T {
  animationCalls.push({ fn: 'withSequence', args: steps, callback: undefined })
  return steps[steps.length - 1] as T
}

export function finishAnimations(): void {
  const run = pending
  pending = []
  for (const cb of run) cb(true)
}

export function setReducedMotion(on: boolean): void {
  reducedMotion = on
}
export function useReducedMotion(): boolean {
  return reducedMotion
}

export const ReduceMotion = { System: 'system', Always: 'always', Never: 'never' } as const

export function useAnimatedScrollHandler(
  handler:
    | ((e: { contentOffset: { x: number; y: number } }) => void)
    | { onScroll?: (e: { contentOffset: { x: number; y: number } }) => void }
): (offset: number) => void {
  return (offset) => {
    const onScroll = typeof handler === 'function' ? handler : handler.onScroll
    onScroll?.({ contentOffset: { x: 0, y: offset } })
  }
}

export function useSharedValue<T>(initial: T): { value: T } {
  const ref = useRef<{ value: T } | null>(null)
  ref.current ??= { value: initial }
  return ref.current
}

export function useAnimatedStyle<T>(fn: () => T): T {
  return fn()
}

export function useDerivedValue<T>(fn: () => T): { value: T } {
  return { value: fn() }
}

export function runOnJS<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return fn
}

export function cancelAnimation(): void {
  // Animations are records; there is nothing running to cancel.
}

export function createAnimatedComponent<P extends object>(
  Component: (props: P) => ReactElement | null
): (props: P) => ReactElement {
  return function AnimatedComponent(props) {
    const key = keyOf(props as Props)
    useEffect(() => {
      mountLog.push({ key, event: 'mount' })
      return () => {
        mountLog.push({ key, event: 'unmount' })
      }
    }, [key])
    return createElement(Component, props)
  }
}

export const Easing = {
  linear: (t: number): number => t,
  ease: (t: number): number => t,
  in: (f: (t: number) => number): ((t: number) => number) => f
}

export function LayoutAnimationConfig(props: Props): ReactElement {
  return createElement('LayoutAnimationConfig', props, props.children)
}

export function reset(): void {
  mountLog.length = 0
  animationCalls.length = 0
  pending = []
  reducedMotion = false
}
