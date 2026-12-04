// Sensor: every colour the phone uses is a role of `palette.json` (palette 2, "Geist Mono", owner pick
// 2026-11-26), the one committed source `tokens.ts` reads. It never skips: the file is in the repo.
import { describe, expect, it } from 'vitest'
import palette from './palette.json'
import { darkColors, lightColors } from './tokens'

const COLOUR = /^(#[0-9a-f]{6}|rgba\(\d{1,3},\d{1,3},\d{1,3},\d?\.?\d+\))$/

describe('tokens.ts colours come from palette.json', () => {
  it.each([
    ['dark', darkColors, palette.dark],
    ['light', lightColors, palette.light]
  ] as const)('%s: every role is the palette entry, no more and no less', (_name, colors, set) => {
    expect(colors).toEqual(set)
    expect(Object.keys(colors).sort()).toEqual(Object.keys(set).sort())
  })

  it('dark and light define the same roles', () => {
    expect(Object.keys(palette.dark).sort()).toEqual(Object.keys(palette.light).sort())
  })

  it.each([
    ['dark', palette.dark],
    ['light', palette.light]
  ] as const)('%s: every value is a hex or rgba colour', (_name, set) => {
    for (const [role, value] of Object.entries(set)) expect(value, role).toMatch(COLOUR)
  })

  it('the Connected dot (ok) is a status colour in both sets', () => {
    expect(palette.dark.ok).toBe('#62c073')
    expect(palette.light.ok).toBe('#297a3a')
  })
})
