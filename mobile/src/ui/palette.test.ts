/// <reference types="node" />
// Sensor: `tokens.ts` is palette 2, "Geist Mono" (owner pick, 2026-11-26), value for value. The
// palette file lives in the spec's mockups folder, which is local-only (`docs/superpowers/` is
// never committed), so on a machine without it the test is skipped and says so.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { darkColors, lightColors } from './tokens'

const FILE = fileURLToPath(
  new URL(
    '../../../docs/superpowers/specs/2026-11-25-android-remote-mockups/palettes.json',
    import.meta.url
  )
)

const camel = (key: string): string => key.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())

type Palette = { name: string; dark: Record<string, string>; light: Record<string, string> }

describe.skipIf(!existsSync(FILE))('tokens.ts is palettes.json "Geist Mono"', () => {
  const palette = (JSON.parse(readFileSync(FILE, 'utf8')) as Palette[]).find(
    (p) => p.name === 'Geist Mono'
  )

  it.each([
    ['dark', darkColors, 'dark'],
    ['light', lightColors, 'light']
  ] as const)('%s roles match one for one', (_name, colors, set) => {
    const source = palette?.[set] ?? {}
    const expected = Object.fromEntries(Object.entries(source).map(([k, v]) => [camel(k), v]))
    // `ok` (the Connected dot) is not in palettes.json: it comes from the connection-state mockups.
    const { ok, ...fromPalette } = colors
    expect(fromPalette).toEqual(expected)
    expect(ok).toBe(set === 'dark' ? '#62c073' : '#297a3a')
  })
})
