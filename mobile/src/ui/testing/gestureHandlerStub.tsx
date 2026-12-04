// `react-native-gesture-handler` for Vitest (aliased in vitest.config.mts). Gestures are plain
// records a test drives by hand; nothing touches the native layer.
//
// API:
//   Gesture.Pan()        chainable. `.onStart/.onUpdate/.onEnd/.onFinalize(cb)` store the callback;
//                        every other method (`activeOffsetY`, `failOffsetX`, `enabled`, `runOnJS`...)
//                        is recorded in `.calls` as [method, args] and returns the same gesture.
//   GestureDetector      renders a 'GestureDetector' host that keeps its `gesture` prop.
//   GestureHandlerRootView  renders a 'GestureHandlerRootView' host.
//   LegacyScrollView     (added for PullScroll) renders a 'ScrollView' host that keeps every prop.
//   panOf(tree)          the first GestureDetector under a react-test-renderer tree (anything with
//                        `root.findAllByType`) as { drag(dy), release() }: the first `drag` fires
//                        onStart, each `drag(dy)` fires onUpdate with translationY = dy, `release()`
//                        fires onEnd then onFinalize (success = true) with the last translationY and
//                        starts over. Wrap the calls in `act`.
//   reset()              nothing to clear (gestures are per-instance); kept so every stub has one.
import { createElement, type ReactElement, type ReactNode } from 'react'

type Props = Record<string, unknown> & { children?: ReactNode }
type Callback = (event: Record<string, unknown>, success?: boolean) => void
type CallbackName = 'onStart' | 'onUpdate' | 'onEnd' | 'onFinalize'

const CALLBACKS: readonly CallbackName[] = ['onStart', 'onUpdate', 'onEnd', 'onFinalize']

export interface PanGesture {
  calls: [string, unknown[]][]
  handlers: Partial<Record<CallbackName, Callback>>
  onStart: (cb: Callback) => PanGesture
  onUpdate: (cb: Callback) => PanGesture
  onEnd: (cb: Callback) => PanGesture
  onFinalize: (cb: Callback) => PanGesture
  activeOffsetY: (...args: unknown[]) => PanGesture
  activeOffsetX: (...args: unknown[]) => PanGesture
  failOffsetX: (...args: unknown[]) => PanGesture
  failOffsetY: (...args: unknown[]) => PanGesture
  enabled: (...args: unknown[]) => PanGesture
  minDistance: (...args: unknown[]) => PanGesture
  runOnJS: (...args: unknown[]) => PanGesture
  /** Any other gesture method is recorded in `calls` and returns the gesture. */
}

function createPan(): PanGesture {
  const gesture = { calls: [], handlers: {} } as unknown as PanGesture
  const receiver: PanGesture = new Proxy(gesture, {
    get(target, prop: string) {
      if (prop === 'calls' || prop === 'handlers') return target[prop]
      if ((CALLBACKS as readonly string[]).includes(prop)) {
        return (cb: Callback) => {
          target.handlers[prop as CallbackName] = cb
          return receiver
        }
      }
      return (...args: unknown[]) => {
        target.calls.push([prop, args])
        return receiver
      }
    }
  })
  return receiver
}

export const Gesture = {
  Pan: (): PanGesture => createPan()
}

export function GestureDetector(props: Props): ReactElement {
  return createElement('GestureDetector', props, props.children)
}

export function GestureHandlerRootView(props: Props): ReactElement {
  return createElement('GestureHandlerRootView', props, props.children)
}

export function LegacyScrollView(props: Props): ReactElement {
  return createElement('ScrollView', props, props.children)
}

interface TreeLike {
  root: { findAllByType: (type: never) => { props: Record<string, unknown> }[] }
}

export function panOf(tree: TreeLike): { drag: (dy: number) => void; release: () => void } {
  const detector = tree.root.findAllByType('GestureDetector' as never)[0]
  if (detector === undefined) throw new Error('panOf: no GestureDetector in the tree')
  const pan = detector.props.gesture as PanGesture
  let started = false
  let last = 0
  const event = (): Record<string, unknown> => ({ translationX: 0, translationY: last })
  return {
    drag(dy) {
      if (!started) {
        started = true
        last = 0
        pan.handlers.onStart?.(event())
      }
      last = dy
      pan.handlers.onUpdate?.(event())
    },
    release() {
      pan.handlers.onEnd?.({ ...event(), velocityY: 0 }, true)
      pan.handlers.onFinalize?.(event(), true)
      started = false
      last = 0
    }
  }
}

export function reset(): void {
  // Gestures hold their own state; nothing module-level to clear.
}
