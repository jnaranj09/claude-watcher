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
//   FadeInDown, FadeOut, LinearTransition, FadeIn, SlideInRight/Left (and any other builder via `builder(name)`)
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
//   useAnimatedStyle(fn) the style fn() returns on this render (see `setNativeStyles`).
//   LayoutAnimationConfig  host that keeps its props (`skipEntering`, `skipExiting`).
//   createAnimatedComponent(C)  (added for PullScroll; also on the default export) a component that renders C with every prop;
//                        mounts are logged like Animated.View's.
//   Easing               (added for PullIndicator) `linear` as a plain function of t; (added for the
//                        list's exit, D4) `ease` the same, and `in(f)` returns f.
//   withSequence(...a)   (added for the list's Needs-you pop, D4) returns its last step at once and
//                        pushes { fn: 'withSequence', args: steps } to `animationCalls` (each step
//                        a `withSpring`/`withTiming` already recorded, so its value is the target).
//   setNativeStyles(b)   (added for the More actions sheet that never showed, device pass 2026-12-04)
//                        off by default. On: `useAnimatedStyle` returns a handle and `Animated.View`
//                        applies it the way Reanimated does on a device. A view's first render gets
//                        what the hook's FIRST updater returns now (Reanimated keeps `initial.updater`
//                        for the hook's life: `PropsFilter`), and every render after writes only the
//                        keys the current updater returns onto what the view already has (the
//                        mapper's `updateProps`): a key the current updater stops returning keeps its
//                        old value. A remounted view starts over.
//   setSpringValue(f)    (added for the pull box's spring past 0, device pass 2026-12-04) the value
//                        a numeric `withSpring(to)` returns becomes f(to) (default: `to`), to model
//                        a frame where the spring has passed its target (`to => to - 10`).
//   reset()              clears mountLog, animationCalls, the pending list, reduced motion, native
//                        styles and the spring value.
import {
  createElement,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode
} from 'react'

type Props = Record<string, unknown> & { children?: ReactNode }

export const mountLog: { key: string; event: 'mount' | 'unmount' }[] = []
export const animationCalls: { fn: string; args: unknown[]; callback: unknown }[] = []
let pending: ((finished: boolean) => void)[] = []
let reducedMotion = false

function keyOf(props: Props): string {
  const key = props.testID ?? props.nativeID
  return typeof key === 'string' ? key : ''
}

const NATIVE_STYLE = Symbol('nativeStyle')
let nativeStyles = false

interface NativeStyleHandle {
  [NATIVE_STYLE]: true
  first: () => Record<string, unknown>
  current: () => Record<string, unknown>
}

function isNativeHandle(style: unknown): style is NativeStyleHandle {
  return typeof style === 'object' && style !== null && NATIVE_STYLE in style
}

/** `setNativeStyles`: each handle in the style (by its place in the flattened list) becomes what
 *  the view holds; `applied` keeps that per mounted view. */
function applyNativeStyles(
  style: unknown,
  applied: { current: Record<string, unknown>[] | null }
): unknown {
  const list = [style].flat(Infinity)
  if (!list.some(isNativeHandle)) return style
  const firstRender = applied.current === null
  const held = applied.current ?? []
  const out = list.map((entry, i) => {
    if (!isNativeHandle(entry)) return entry
    const base = firstRender ? { ...entry.first() } : (held[i] ?? {})
    held[i] = { ...base, ...entry.current() }
    return { ...held[i] }
  })
  applied.current = held
  return out
}

function animatedHost(name: string): (props: Props) => ReactElement {
  return function AnimatedHost(props) {
    const key = keyOf(props)
    const applied = useRef<Record<string, unknown>[] | null>(null)
    useEffect(() => {
      mountLog.push({ key, event: 'mount' })
      return () => {
        mountLog.push({ key, event: 'unmount' })
      }
    }, [key])
    const style = applyNativeStyles(props.style, applied)
    return createElement(name, style === props.style ? props : { ...props, style }, props.children)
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

function record<T>(fn: string, target: T, args: unknown[]): T {
  const callback = [...args].reverse().find((a) => typeof a === 'function')
  animationCalls.push({ fn, args, callback })
  if (typeof callback === 'function') pending.push(callback as (finished: boolean) => void)
  return target
}

let springValue: (to: number) => number = (to) => to

export function setSpringValue(f: (to: number) => number): void {
  springValue = f
}

export function withSpring<T>(to: T, ...rest: unknown[]): T {
  const shown = (typeof to === 'number' ? springValue(to) : to) as T
  return record('withSpring', shown, [to, ...rest])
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

export function setNativeStyles(on: boolean): void {
  nativeStyles = on
}

export function useAnimatedStyle<T>(fn: () => T): T {
  // The hook's first updater, kept for its life (a state initializer that returns it).
  const [first] = useState(() => fn)
  if (!nativeStyles) return fn()
  const handle: NativeStyleHandle = {
    [NATIVE_STYLE]: true,
    first: first as () => Record<string, unknown>,
    current: fn as () => Record<string, unknown>
  }
  return handle as T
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
  nativeStyles = false
  springValue = (to) => to
}
