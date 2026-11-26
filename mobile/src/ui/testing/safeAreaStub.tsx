// `react-native-safe-area-context` for Vitest (aliased in vitest.config.mts): no insets.
import type { ReactNode } from 'react'

export const useSafeAreaInsets = (): {
  top: number
  bottom: number
  left: number
  right: number
} => ({
  top: 0,
  bottom: 0,
  left: 0,
  right: 0
})
export const SafeAreaProvider = ({ children }: { children?: ReactNode }): ReactNode => children
