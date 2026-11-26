// `react-native` for Vitest (aliased in vitest.config.mts): host elements that keep their props, so
// a test can read a primitive's styles, `hitSlop` and accessibility props. Real React Native cannot
// load under Node (Flow-typed sources), and the sensors need props, not pixels. Only what `src/ui`
// and the screens use is here.
import { createElement, type ReactElement, type ReactNode } from 'react'

type Props = Record<string, unknown> & { children?: ReactNode }

function host(name: string): (props: Props) => ReactElement {
  return (props) => createElement(name, props, props.children)
}

export const View = host('View')
export const Text = host('Text')
export const ScrollView = host('ScrollView')
export const TextInput = host('TextInput')
export const KeyboardAvoidingView = host('KeyboardAvoidingView')
export const ActivityIndicator = host('ActivityIndicator')
export const Image = host('Image')

/** A `Pressable` resolves its function `style` and `children` as if not pressed. */
export function Pressable(props: Props): ReactElement {
  const { style, children, ...rest } = props
  const resolvedStyle =
    typeof style === 'function' ? (style as (s: object) => unknown)({ pressed: false }) : style
  const resolvedChildren =
    typeof children === 'function'
      ? (children as (s: object) => ReactNode)({ pressed: false })
      : children
  return createElement('Pressable', { ...rest, style: resolvedStyle }, resolvedChildren)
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

export const BackHandler = {
  addEventListener: (...args: [string, () => boolean]): { remove: () => void } => {
    void args
    return { remove: () => undefined }
  }
}
