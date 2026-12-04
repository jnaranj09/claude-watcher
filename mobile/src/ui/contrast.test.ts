// Sensor (mobile-design.md "Contrast"): every text/background token pair meets the M3 line, in the
// dark and the light set. Text is at least 4.5:1; large text, icons and outlines at least 3:1. A
// colour edit in `tokens.ts` that drops a pair under its line fails here.
import { describe, expect, it } from 'vitest'
import { darkColors, lightColors, type ColorRoles } from './tokens'

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const channel = (v: number): number => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  )
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

type Role = keyof ColorRoles
interface Pair {
  fg: Role
  bg: Role
  min: number
  use: string
}

const TEXT = 4.5
const LARGE = 3
const GROUNDS: Role[] = ['bg', 'surfLo', 'surf', 'surfHi']

/** Every pair a primitive or a screen draws. */
const PAIRS: Pair[] = [
  ...GROUNDS.flatMap((bg): Pair[] => [
    { fg: 'on', bg, min: TEXT, use: 'text' },
    { fg: 'onVar', bg, min: TEXT, use: 'secondary text' },
    { fg: 'outline', bg, min: LARGE, use: 'field and chip outline' },
    { fg: 'primary', bg, min: TEXT, use: 'text button' },
    { fg: 'error', bg, min: TEXT, use: 'error text, Deny' },
    { fg: 'needsInk', bg, min: TEXT, use: 'Needs you label' },
    { fg: 'working', bg, min: LARGE, use: 'Working ring' },
    { fg: 'idle', bg, min: LARGE, use: 'Idle ring' }
  ]),
  { fg: 'on', bg: 'surfHst', min: TEXT, use: 'unselected badge, switch off track' },
  { fg: 'onVar', bg: 'surfHst', min: TEXT, use: 'secondary text on a key' },
  { fg: 'outline', bg: 'surfHst', min: LARGE, use: 'switch off thumb' },
  { fg: 'onPrimary', bg: 'primary', min: TEXT, use: 'filled button' },
  { fg: 'onPrimaryCtr', bg: 'primaryCtr', min: TEXT, use: 'tonal button, selected chip' },
  { fg: 'onSecondaryCtr', bg: 'secondaryCtr', min: TEXT, use: 'secondary container' },
  { fg: 'onNeeds', bg: 'needs', min: TEXT, use: 'Needs you mark and badge' },
  { fg: 'needsInk', bg: 'bg', min: LARGE, use: 'Needs you tab indicator' },
  { fg: 'needsInk', bg: 'bg', min: LARGE, use: 'the Needs you ring and the card border' },
  { fg: 'onVar', bg: 'bg', min: TEXT, use: 'the command line on a Needs you card' },
  { fg: 'bg', bg: 'needsInk', min: TEXT, use: 'the ! in the Needs you disk' },
  { fg: 'onNeedsCtr', bg: 'needsCtr', min: TEXT, use: 'pending command on a Needs you card' },
  { fg: 'on', bg: 'needsCtr', min: TEXT, use: 'card title' },
  { fg: 'needsInk', bg: 'needsCtr', min: LARGE, use: 'Needs you card accent' },
  { fg: 'needsInk', bg: 'needsCtr', min: TEXT, use: 'the 12 sp status word on a Needs you card' },
  { fg: 'onVar', bg: 'needsCtr', min: TEXT, use: 'the age on a Needs you card' },
  { fg: 'onError', bg: 'error', min: TEXT, use: 'filled error' },
  { fg: 'onErrorCtr', bg: 'errorCtr', min: TEXT, use: 'error banner' },
  { fg: 'termFg', bg: 'termBg', min: TEXT, use: 'terminal text' },
  { fg: 'termDim', bg: 'termBg', min: TEXT, use: 'terminal dim text' },
  { fg: 'termAcc', bg: 'termBg', min: TEXT, use: 'terminal accent' },
  { fg: 'termGold', bg: 'termBg', min: TEXT, use: 'terminal gold' },
  { fg: 'termFg', bg: 'termSel', min: TEXT, use: 'selected terminal text' },
  { fg: 'termDim', bg: 'termSel', min: TEXT, use: 'selected dim terminal text' },
  { fg: 'kbdText', bg: 'kbdKey', min: TEXT, use: 'extra key label' },
  { fg: 'ok', bg: 'surfHst', min: LARGE, use: 'the Connected dot in its pill' },
  { fg: 'needsInk', bg: 'surfLo', min: LARGE, use: 'the switcher dot: Needs you elsewhere' },
  { fg: 'working', bg: 'surfLo', min: LARGE, use: 'the switcher dot: Working elsewhere' },
  { fg: 'idle', bg: 'surfLo', min: LARGE, use: 'the switcher dot: Idle elsewhere' },
  { fg: 'on', bg: 'surfHi', min: TEXT, use: 'text in the banner card' },
  { fg: 'onVar', bg: 'surfHi', min: TEXT, use: 'detail in the banner card' },
  { fg: 'error', bg: 'errorCtr', min: LARGE, use: 'the ring of the error banner icon' },
  { fg: 'on', bg: 'kbdBg', min: TEXT, use: 'text on the key strip' },
  { fg: 'primary', bg: 'outlineVar', min: LARGE, use: 'the progress bar fill on its track' }
]

describe.each([
  ['dark', darkColors],
  ['light', lightColors]
])('%s colours', (_name, colors) => {
  it.each(PAIRS)('$fg on $bg ($use) is at least $min:1', ({ fg, bg, min }) => {
    expect(ratio(colors[fg], colors[bg])).toBeGreaterThanOrEqual(min)
  })
})
