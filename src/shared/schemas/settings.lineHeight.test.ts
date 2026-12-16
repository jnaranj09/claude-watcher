// Terminal line height (row spacing): an additive v1 field, bounded, failing closed out of range.
import { describe, it, expect } from 'vitest'
import {
  SettingsSchema,
  SettingsPatchSchema,
  parseSettings,
  DEFAULT_SETTINGS,
  DEFAULT_TERMINAL_LINE_HEIGHT,
  TERMINAL_LINE_HEIGHT_MIN,
  TERMINAL_LINE_HEIGHT_MAX
} from './settings'

describe('terminalLineHeight — additive on v1', () => {
  it('defaults to xterm’s own 1.0', () => {
    expect(DEFAULT_TERMINAL_LINE_HEIGHT).toBe(1)
    expect(DEFAULT_SETTINGS.terminalLineHeight).toBe(1)
  })

  it('a file written before the field existed still loads, with the default and its other values', () => {
    const parsed = parseSettings({ version: 1, soundEnabled: false, terminalFontSize: 18 })
    expect(parsed.terminalLineHeight).toBe(1)
    expect(parsed.soundEnabled).toBe(false)
    expect(parsed.terminalFontSize).toBe(18)
  })

  it('keeps a stored value inside the range, both ends included', () => {
    for (const v of [TERMINAL_LINE_HEIGHT_MIN, 1.3, TERMINAL_LINE_HEIGHT_MAX]) {
      expect(parseSettings({ ...DEFAULT_SETTINGS, terminalLineHeight: v }).terminalLineHeight).toBe(
        v
      )
    }
  })

  it('fails closed on a stored value outside the range or not a number', () => {
    for (const bad of [0.9, 2.1, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, '1.2', null]) {
      expect(
        SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, terminalLineHeight: bad }).success
      ).toBe(false)
    }
  })

  it('a patch carries only the line height, and an out-of-range patch is refused', () => {
    expect(SettingsPatchSchema.parse({ terminalLineHeight: 1.5 })).toEqual({
      terminalLineHeight: 1.5
    })
    // A patch without the field must not fill it in (no `.default()` in the patch schema).
    expect(SettingsPatchSchema.parse({ soundEnabled: true })).toEqual({ soundEnabled: true })
    expect(SettingsPatchSchema.safeParse({ terminalLineHeight: 2.5 }).success).toBe(false)
    expect(SettingsPatchSchema.safeParse({ terminalLineHeight: 0.5 }).success).toBe(false)
  })
})
