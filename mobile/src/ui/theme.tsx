// The colour roles in force: the system's light or dark scheme, unless a test or a preview forces
// one with `ThemeProvider`. Every primitive reads its colours here, never from `tokens.ts` directly.
import { createContext, useContext } from 'react'
import { useColorScheme } from 'react-native'
import { darkColors, lightColors, type ColorRoles } from './tokens'

const ThemeContext = createContext<ColorRoles | null>(null)

export const ThemeProvider = ThemeContext.Provider

export function useColors(): ColorRoles {
  const forced = useContext(ThemeContext)
  const scheme = useColorScheme()
  return forced ?? (scheme === 'light' ? lightColors : darkColors)
}

/** `#rrggbb` with an alpha: the M3 state layer is the content colour at 8 to 10 % over the container. */
export function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}
