// Invariant I17 of phone tags (spec 2026-12-10 "Invariants", mobile-design.md "Contrast"): every
// `TAG_COLORS` name has its three phone tag roles (`tag<Name>Fill`, `tag<Name>Border`,
// `tag<Name>Text`) in the dark and the light set; the text on its fill is at least 4.5:1 and the
// border is at least 3:1 on every ground a chip sits on. A new tag colour with no roles, or a role
// edit under its line, fails here. `contrast.test.ts` keeps its WCAG helpers file-local, so this
// file has its own copy of the same formula. LOCKED (`docs/agent/invariants.lock`): a builder
// never edits this file; changing an invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import { TAG_COLORS } from '@shared/schemas/tag'
import { darkColors, lightColors } from './tokens'

const HEX = /^#[0-9a-f]{6}$/i

/** NaN for anything but `#rrggbb`, so a missing role can never pass a floor. */
function luminance(hex: string): number {
  if (!HEX.test(hex)) return Number.NaN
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

const TEXT = 4.5
const LARGE = 3
const GROUNDS = ['bg', 'surfLo', 'surfHi'] as const

const capitalised = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1)

describe.each([
  ['dark', darkColors],
  ['light', lightColors]
])('%s tag colours', (_set, colors) => {
  /** Every role of the set by name, tag roles included (they are not all in the old pairs). */
  const roles = new Map<string, string>(Object.entries(colors))
  const role = (name: string): string => roles.get(name) ?? 'missing'

  it.each([...TAG_COLORS])('%s has its fill, border and text roles as hex colours', (color) => {
    const n = capitalised(color)
    expect([role(`tag${n}Fill`), role(`tag${n}Border`), role(`tag${n}Text`)]).toEqual([
      expect.stringMatching(HEX),
      expect.stringMatching(HEX),
      expect.stringMatching(HEX)
    ])
  })

  it.each([...TAG_COLORS])('%s text on its fill is at least 4.5:1', (color) => {
    const n = capitalised(color)
    expect(ratio(role(`tag${n}Text`), role(`tag${n}Fill`))).toBeGreaterThanOrEqual(TEXT)
  })

  it.each(TAG_COLORS.flatMap((color) => GROUNDS.map((ground) => [color, ground] as const)))(
    '%s border on %s is at least 3:1',
    (color, ground) => {
      const n = capitalised(color)
      expect(ratio(role(`tag${n}Border`), role(ground))).toBeGreaterThanOrEqual(LARGE)
    }
  )
})
