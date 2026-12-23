// The phone's design tokens (spec 2026-11-25 §9 "Design system"): Material 3 colour roles, the 4 dp
// spacing grid, the M3 type scale and the shape scale. The colours are palette 2, "Geist Mono"
// (owner pick, 2026-11-26), read from `palette.json` beside this file (one source; `palette.test.ts`
// pins it): monochrome, so gold Needs you is the only loud colour. `contrast.test.ts` checks
// every text/background pair below. Only this file may hold raw colours and spacing numbers
// (`eslint.config.mjs` bans them elsewhere under `src/`).

import { RPC_TIMEOUT_MS } from '../connection/constants'
import palette from './palette.json'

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
  /** The terminal's selection highlight (a long-press); the text on it keeps its colour. */
  termSel: string
  kbdBg: string
  kbdKey: string
  kbdFn: string
  kbdText: string
  scrim: string
  /** Connected: a status colour only (a dot), never an action. From the connection-state mockups. */
  ok: string
  /** Tag chip colours (spec 2026-12-10 "Colours"): one fill, border and text per `TAG_COLORS` name. */
  tagSlateFill: string
  tagSlateBorder: string
  tagSlateText: string
  tagBlueFill: string
  tagBlueBorder: string
  tagBlueText: string
  tagGreenFill: string
  tagGreenBorder: string
  tagGreenText: string
  tagAmberFill: string
  tagAmberBorder: string
  tagAmberText: string
  tagVioletFill: string
  tagVioletBorder: string
  tagVioletText: string
  tagRoseFill: string
  tagRoseBorder: string
  tagRoseText: string
  tagRedFill: string
  tagRedBorder: string
  tagRedText: string
  tagLimeFill: string
  tagLimeBorder: string
  tagLimeText: string
  tagTealFill: string
  tagTealBorder: string
  tagTealText: string
  tagCyanFill: string
  tagCyanBorder: string
  tagCyanText: string
  tagIndigoFill: string
  tagIndigoBorder: string
  tagIndigoText: string
  tagPinkFill: string
  tagPinkBorder: string
  tagPinkText: string
}

/** The two role sets are `palette.json` (committed here: Geist Mono, the one source of every colour). */
export const darkColors: ColorRoles = palette.dark
export const lightColors: ColorRoles = palette.light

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
  emptyIcon: 48,
  hero: 80,
  dot: 8,
  /** The switcher's corner dot: `dot` plus a 2 dp ring each side. */
  cornerDot: 12,
  /** An upload's progress bar. */
  progressBar: 4,
  /** A recent photo in the attach sheet. */
  photoTile: 72,
  hairline: 1,
  outlineFocus: 2,
  /** A tag checkbox's box. */
  checkbox: 20,
  /** The filter sheet's Tag and Folder boxes grow to this, then scroll on their own. */
  filterBox: 192,
  /** The bottom fade of a box that scrolls on its own, while more rows are below. */
  fade: 32,
  /** A compact control's drawn height (a `SegmentedButton` segment, the chat toolbar's Copy);
   *  `hitSlop` grows its touch area to `touch.min`. */
  compact: 32,
  /** A small icon beside a word (a `SegmentedButton` tab, the chat toolbar's Copy). */
  iconSmall: 18,
  /** The drawn circle of an `ActionButton`; its pressable is `touch.min`. */
  action: 36,
  /** The icon inside it. */
  actionIcon: 20,
  /** Between two of claude's activity dots. */
  dotGap: 6
} as const

/** M3 window size classes: a window narrower than `mediumMin` dp is compact (a phone held upright). */
export const windowClass = { mediumMin: 600 } as const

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
  labelSmall: { fontSize: 11, lineHeight: 16, fontWeight: '500', letterSpacing: 0.5 },
  /** Chat prose: `bodyLarge` with more room between lines (owner, 2026-12-17). */
  chatBody: { fontSize: 16, lineHeight: 26, fontWeight: '400', letterSpacing: 0.5 }
} as const satisfies Record<string, TypeRole>

export type TypeName = keyof typeof type

/** The monospace face (a command, a key label); the terminal itself uses xterm's own. */
export const monoFamily = 'monospace'

/** M3 state layers: the content colour over the container at these opacities. */
export const stateLayer = { hover: 0.08, pressed: 0.1, focus: 0.1, disabled: 0.38 } as const

/** Motion (phone-motion design). Springs feed Reanimated's `withSpring`; times are in ms, distances
 *  in dp, scales are unitless. `resyncTimeout` is how long a pull waits for the resync, the same as
 *  one rpc. */
export const motion = {
  spring: { damping: 14, stiffness: 180, mass: 1 },
  springSnappy: { damping: 18, stiffness: 320, mass: 0.8 },
  springSettle: { damping: 26, stiffness: 220, mass: 1, overshootClamping: true },
  stagger: 40,
  staggerCap: 8,
  exit: 180,
  pressScale: 0.96,
  popScale: 1.03,
  pullArm: 72,
  pullMax: 120,
  /** One turn of the pull indicator's spin, in ms. */
  spin: 900,
  /** Degrees the pull indicator's arc turns over a full pull (progress 0..1). */
  pullTurn: 180,
  /** Fraction of the pull indicator's ring drawn while refreshing. */
  refreshingArc: 0.75,
  /** A dialog's scale where its enter starts. */
  dialogFromScale: 0.92,
  /** A dialog's scale where its leave ends. */
  dialogLeaveScale: 0.96,
  /** The shortest time a pull shows `Refreshing`, in ms: one full spin, so an instant answer
   *  still reads as a refresh. A slower answer ends it when it lands. */
  refreshMin: 900,
  /** One cycle of the activity dots' jump, in ms. */
  dotCycle: 1200,
  /** How high an activity dot jumps. */
  dotRise: 6,
  /** How much later each dot jumps than the one before it, in ms. */
  dotStagger: 150,
  /** A moving dot's opacity at rest; 1 at the top of the jump. */
  dotLow: 0.5,
  resyncTimeout: RPC_TIMEOUT_MS
} as const

/** The switch's track (M3: 52 x 32), and the width of a chip's visible body. */
export const control = {
  switchWidth: 52,
  switchHeight: 32,
  switchThumb: 24,
  chipHeight: 32
} as const
