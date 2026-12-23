// `react-native` for Vitest (aliased in vitest.config.mts): host elements that keep their props, so
// a test can read a primitive's styles, `hitSlop` and accessibility props. Real React Native cannot
// load under Node (Flow-typed sources), and the sensors need props, not pixels. Only what `src/ui`
// and the screens use is here.
import { act, createElement, useState, type ReactElement, type ReactNode } from 'react'

// React Native has it as a global; Node does not.
globalThis.requestAnimationFrame ??= (callback) => Number(setTimeout(() => callback(0), 0))

type Props = Record<string, unknown> & { children?: ReactNode }

function host(name: string): (props: Props) => ReactElement {
  return (props) => createElement(name, props, props.children)
}

export const View = host('View')
export const Text = host('Text')
export const ScrollView = host('ScrollView')
export const RefreshControl = host('RefreshControl')
export const TextInput = host('TextInput')
export const KeyboardAvoidingView = host('KeyboardAvoidingView')
export const ActivityIndicator = host('ActivityIndicator')
export const Image = host('Image')

/** `Keyboard` for tests: `dismissCalls.count` counts `Keyboard.dismiss()` (the focused field let go);
 *  `showKeyboard(true|false, screenY)` is the system opening, moving or closing it, `screenY` its top
 *  edge in the window. */
export const dismissCalls = { count: 0 }
type KeyboardListener = () => void
const keyboardListeners = {
  keyboardDidShow: new Set<KeyboardListener>(),
  keyboardDidHide: new Set<KeyboardListener>()
}
let keyboardMetrics: { screenY: number } | undefined
export const Keyboard = {
  dismiss: (): void => {
    dismissCalls.count += 1
  },
  isVisible: (): boolean => keyboardMetrics !== undefined,
  metrics: (): { screenY: number } | undefined => keyboardMetrics,
  addListener(
    event: keyof typeof keyboardListeners,
    listener: KeyboardListener
  ): { remove: () => void } {
    keyboardListeners[event].add(listener)
    return { remove: () => keyboardListeners[event].delete(listener) }
  }
}
/** Test hook: call inside `act`. */
export function showKeyboard(open: boolean, screenY = 500): void {
  keyboardMetrics = open ? { screenY } : undefined
  keyboardListeners[open ? 'keyboardDidShow' : 'keyboardDidHide'].forEach((l) => l())
}

/** Test hook: every `AccessibilityInfo.setAccessibilityFocus` call, with the handle it got. */
export const focusCalls: unknown[] = []
/** The ref's node is its own handle (a test's `createNodeMock` makes the node). */
export const findNodeHandle = (node: unknown): unknown => node ?? null
export const AccessibilityInfo = {
  setAccessibilityFocus: (handle: unknown): void => {
    focusCalls.push(handle)
  }
}

/** A `Pressable` is not pressed until a test presses it: `pressIn(node)` / `pressOut(node)` (below)
 *  re-render it with `pressed: true` / `false`, so its function `style` and `children` resolve for
 *  that state, and call the caller's `onPressIn` / `onPressOut`. */
export function Pressable(props: Props): ReactElement {
  const [pressed, setPressed] = useState(false)
  const { style, children, onPressIn, onPressOut, ...rest } = props
  const resolvedStyle =
    typeof style === 'function' ? (style as (s: object) => unknown)({ pressed }) : style
  const resolvedChildren =
    typeof children === 'function' ? (children as (s: object) => ReactNode)({ pressed }) : children
  return createElement(
    'Pressable',
    {
      ...rest,
      style: resolvedStyle,
      onPressIn: (e: unknown) => {
        setPressed(true)
        if (typeof onPressIn === 'function') (onPressIn as (e: unknown) => void)(e)
      },
      onPressOut: (e: unknown) => {
        setPressed(false)
        if (typeof onPressOut === 'function') (onPressOut as (e: unknown) => void)(e)
      }
    },
    resolvedChildren
  )
}

type PressNode = { props: Record<string, unknown> }
/** Test hook: a finger goes down on the 'Pressable' host `node` (a react-test-renderer instance). */
export function pressIn(node: PressNode): void {
  act(() => (node.props.onPressIn as (e: object) => void)({}))
}
/** Test hook: the finger leaves it. */
export function pressOut(node: PressNode): void {
  act(() => (node.props.onPressOut as (e: object) => void)({}))
}

export function Modal(props: Props): ReactElement | null {
  return props.visible === false ? null : createElement('Modal', props, props.children)
}

export const StyleSheet = {
  create: <T,>(styles: T): T => styles,
  hairlineWidth: 1,
  absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  flatten(style: unknown): Record<string, unknown> {
    if (Array.isArray(style)) {
      return style.reduce<Record<string, unknown>>(
        (acc, s) => ({ ...acc, ...StyleSheet.flatten(s) }),
        {}
      )
    }
    return typeof style === 'object' && style !== null
      ? { ...(style as Record<string, unknown>) }
      : {}
  }
}

export const Platform = {
  OS: 'android',
  Version: 34,
  select: <T,>(o: { android?: T; default?: T }): T | undefined => o.android ?? o.default
}

/** Tests set the window size here (dp). Wide by default, so the top bar shows its full pill. */
export const windowSize: { value: { width: number; height: number } } = {
  value: { width: 800, height: 1280 }
}
export function useWindowDimensions(): {
  width: number
  height: number
  scale: number
  fontScale: number
} {
  return { ...windowSize.value, scale: 1, fontScale: 1 }
}

/** Tests set the system colour scheme here. */
export const scheme: { value: 'dark' | 'light' } = { value: 'dark' }
export function useColorScheme(): 'dark' | 'light' {
  return scheme.value
}

/** `AppState` for tests: `emit('background')` as the system would. */
type AppStateListener = (state: string) => void
const appStateListeners = new Set<AppStateListener>()
export const AppState = {
  currentState: 'active',
  addEventListener(_event: 'change', listener: AppStateListener): { remove: () => void } {
    appStateListeners.add(listener)
    return { remove: () => appStateListeners.delete(listener) }
  },
  /** Test hook: the system moves the app. */
  emit(state: string): void {
    AppState.currentState = state
    appStateListeners.forEach((l) => l(state))
  }
}

/** `BackHandler` for tests: keeps its listeners; `press()` fires `hardwareBackPress` as the system
 *  would (newest listener first, stops at the first that handles it) and says whether one did. */
type BackListener = () => boolean
const backListeners: BackListener[] = []
export const BackHandler = {
  addEventListener(_event: 'hardwareBackPress', listener: BackListener): { remove: () => void } {
    backListeners.push(listener)
    return {
      remove: () => {
        const at = backListeners.lastIndexOf(listener)
        if (at !== -1) backListeners.splice(at, 1)
      }
    }
  },
  /** Test hook: the system back button or gesture. */
  press(): boolean {
    return [...backListeners].reverse().some((l) => l())
  },
  /** Test hook: drop every listener, so trees an earlier test left mounted cannot answer a press. */
  reset(): void {
    backListeners.length = 0
  }
}
