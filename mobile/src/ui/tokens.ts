// The phone's design tokens (spec 2026-11-25 §9 "Design system"): Material 3 colour roles, the 4 dp
// spacing grid, the M3 type scale and the shape scale. The colours are palette 2, "Geist Mono"
// (owner pick, 2026-11-26), copied from `docs/superpowers/specs/2026-11-25-android-remote-mockups/
// palettes.json`: monochrome, so gold Needs you is the only loud colour. `contrast.test.ts` checks
// every text/background pair below. Only this file may hold raw colours and spacing numbers
// (`eslint.config.mjs` bans them elsewhere under `src/`).

export interface ColorRoles {
  bg: string
  surfLo: string
  surf: string
  surfHi: string
  surfHst: string
  on: string
  onVar: string
  outline: string
  outlineVar: string
  primary: string
  onPrimary: string
  primaryCtr: string
  onPrimaryCtr: string
  secondary: string
  onSecondary: string
  secondaryCtr: string
  onSecondaryCtr: string
  tertiary: string
  onTertiary: string
  needs: string
  onNeeds: string
  needsCtr: string
  onNeedsCtr: string
  needsInk: string
  working: string
  idle: string
  error: string
  onError: string
  errorCtr: string
  onErrorCtr: string
  wsIndigo: string
  wsTeal: string
  wsPink: string
  termBg: string
  termFg: string
  termDim: string
  termAcc: string
  termGold: string
  kbdBg: string
  kbdKey: string
  kbdFn: string
  kbdText: string
  scrim: string
  /** Connected: a status colour only (a dot), never an action. From the connection-state mockups. */
  ok: string
}

export const darkColors: ColorRoles = {
  bg: '#0a0a0a',
  surfLo: '#111111',
  surf: '#161616',
  surfHi: '#1f1f1f',
  surfHst: '#2a2a2a',
  on: '#ededed',
  onVar: '#a1a1a1',
  outline: '#8f8f8f',
  outlineVar: '#2e2e2e',
  primary: '#ededed',
  onPrimary: '#0a0a0a',
  primaryCtr: '#333333',
  onPrimaryCtr: '#ededed',
  secondary: '#a1a1a1',
  onSecondary: '#0a0a0a',
  secondaryCtr: '#262626',
  onSecondaryCtr: '#ededed',
  tertiary: '#52a8ff',
  onTertiary: '#0a0a0a',
  needs: '#ffc53d',
  onNeeds: '#0a0a0a',
  needsCtr: '#2b2410',
  onNeedsCtr: '#ffe3a3',
  needsInk: '#ffc53d',
  working: '#52a8ff',
  idle: '#8f8f8f',
  error: '#ff6166',
  onError: '#0a0a0a',
  errorCtr: '#3c1618',
  onErrorCtr: '#ffd1d2',
  wsIndigo: '#bf7af0',
  wsTeal: '#45dec5',
  wsPink: '#f75f8f',
  termBg: '#0a0a0a',
  termFg: '#ededed',
  termDim: '#a1a1a1',
  termAcc: '#52a8ff',
  termGold: '#ffc53d',
  kbdBg: '#161616',
  kbdKey: '#2a2a2a',
  kbdFn: '#1f1f1f',
  kbdText: '#ededed',
  scrim: 'rgba(8,8,10,0.62)',
  ok: '#62c073'
}

export const lightColors: ColorRoles = {
  bg: '#ffffff',
  surfLo: '#fafafa',
  surf: '#f5f5f5',
  surfHi: '#ededed',
  surfHst: '#e5e5e5',
  on: '#171717',
  onVar: '#5c5c5c',
  outline: '#7d7d7d',
  outlineVar: '#e0e0e0',
  primary: '#171717',
  onPrimary: '#ffffff',
  primaryCtr: '#e5e5e5',
  onPrimaryCtr: '#171717',
  secondary: '#4d4d4d',
  onSecondary: '#ffffff',
  secondaryCtr: '#ededed',
  onSecondaryCtr: '#171717',
  tertiary: '#0761d1',
  onTertiary: '#ffffff',
  needs: '#ffc53d',
  onNeeds: '#171717',
  needsCtr: '#fff4d6',
  onNeedsCtr: '#4d3600',
  needsInk: '#7d5200',
  working: '#0761d1',
  idle: '#7d7d7d',
  error: '#c0152a',
  onError: '#ffffff',
  errorCtr: '#fde2e4',
  onErrorCtr: '#6e0d17',
  wsIndigo: '#7c3aed',
  wsTeal: '#0f766e',
  wsPink: '#be185d',
  termBg: '#ffffff',
  termFg: '#171717',
  termDim: '#5c5c5c',
  termAcc: '#0761d1',
  termGold: '#7d5200',
  kbdBg: '#e4e6ea',
  kbdKey: '#ffffff',
  kbdFn: '#cfd2d8',
  kbdText: '#1a1a1a',
  scrim: 'rgba(20,20,24,0.32)',
  ok: '#297a3a'
}

/** The 4 dp spacing grid (M3). `touch` is the smallest touch target; `gap` the smallest space
 *  between two of them. */
export const space = {
  none: 0,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32
} as const

export const touch = { min: 48, gap: 8 } as const

/** Sizes of the fixed-size parts (icons, status shapes, bars). */
export const size = {
  icon: 24,
  statusMark: 20,
  topBar: 64,
  topBarSmall: 56,
  field: 56,
  listItem: 56,
  listItemTwo: 72,
  badge: 20,
  handle: 32,
  handleHeight: 4,
  indicator: 3,
  idleBar: 8,
  statusIcon: 40,
  hero: 80,
  dot: 8,
  cardAccent: 4,
  hairline: 1,
  outlineFocus: 2
} as const

export const shape = { xs: 4, sm: 8, md: 12, lg: 16, xl: 28, full: 999 } as const

export interface TypeRole {
  fontSize: number
  lineHeight: number
  fontWeight: '400' | '500' | '600'
  letterSpacing: number
}

/** The M3 type scale, in sp: React Native text follows the system font size (`allowFontScaling`
 *  stays on, `eslint.config.mjs`). */
export const type = {
  headlineSmall: { fontSize: 24, lineHeight: 32, fontWeight: '400', letterSpacing: 0 },
  titleLarge: { fontSize: 22, lineHeight: 28, fontWeight: '400', letterSpacing: 0 },
  titleMedium: { fontSize: 16, lineHeight: 24, fontWeight: '500', letterSpacing: 0.15 },
  titleSmall: { fontSize: 14, lineHeight: 20, fontWeight: '500', letterSpacing: 0.1 },
  bodyLarge: { fontSize: 16, lineHeight: 24, fontWeight: '400', letterSpacing: 0.5 },
  bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: '400', letterSpacing: 0.25 },
  bodySmall: { fontSize: 12, lineHeight: 16, fontWeight: '400', letterSpacing: 0.4 },
  labelLarge: { fontSize: 14, lineHeight: 20, fontWeight: '500', letterSpacing: 0.1 },
  labelMedium: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.5 },
  labelSmall: { fontSize: 11, lineHeight: 16, fontWeight: '500', letterSpacing: 0.5 }
} as const satisfies Record<string, TypeRole>

export type TypeName = keyof typeof type

/** The monospace face (a command, a key label); the terminal itself uses xterm's own. */
export const monoFamily = 'monospace'

/** M3 state layers: the content colour over the container at these opacities. */
export const stateLayer = { hover: 0.08, pressed: 0.1, focus: 0.1, disabled: 0.38 } as const

/** The switch's track (M3: 52 x 32), and the width of a chip's visible body. */
export const control = {
  switchWidth: 52,
  switchHeight: 32,
  switchThumb: 24,
  chipHeight: 32
} as const
