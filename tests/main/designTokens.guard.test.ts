// Design tokens (design.md "UI pipeline" stage 2): design/desktop-ui.fig owns every token and the CSS
// follows it. Fails on a token missing on either side and on a value that differs. The CSS value is
// RESOLVED first (`var()` chains, `rgba()`, `color-mix(in srgb, …)`), so a role token and a mixed
// fill are compared too and no allow-list is needed. CSS is read with postcss, so a comment that
// mentions `--x: 1px` is not a token. Only the Default theme's top-level `:root` is compared; Liquid
// Glass and Paper are not in the design file.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Rule, parse } from 'postcss'
import { describe, expect, it } from 'vitest'
import { snapshotOf } from '../../tools/design/snapshot.mjs'
import { ROOT, parseDesign, readDesign, readDesignMap } from './designSource'

const THEME_FILES = ['tokens.css', 'motion.css'].map((f) =>
  resolve(ROOT, 'src/renderer/src/styles', f)
)

type Rgba = readonly [r: number, g: number, b: number, a: number]

/** Custom properties of the top-level `:root` blocks, name → value as written. */
export function cssTokens(css: string): Map<string, string> {
  const out = new Map<string, string>()
  parse(css).walkDecls(/^--/, (decl) => {
    const rule = decl.parent
    if (!(rule instanceof Rule) || rule.selector !== ':root') return
    if (rule.parent?.type !== 'root') return
    if (out.has(decl.prop)) throw new Error(`css: ${decl.prop} declared twice`)
    out.set(decl.prop, decl.value.replace(/\s+/g, ' ').trim())
  })
  return out
}

/** The value with a whole-value `var(--x)` followed to its end; throws on an unknown name. */
function follow(value: string, all: Map<string, string>, seen: readonly string[] = []): string {
  const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  if (name === undefined) return value
  const next = all.get(name)
  if (next === undefined || seen.includes(name)) throw new Error(`css: cannot resolve ${name}`)
  return follow(next, all, [...seen, name])
}

/** `color-mix(in srgb, X p%, Y)`: premultiplied, as the browser mixes it. */
function mix(x: Rgba, y: Rgba, p: number): Rgba {
  const a = x[3] * p + y[3] * (1 - p)
  const channel = (i: 0 | 1 | 2): number =>
    a === 0 ? 0 : (x[i] * x[3] * p + y[i] * y[3] * (1 - p)) / a
  return [channel(0), channel(1), channel(2), a]
}

/** `#rrggbb` as numbers, or null. */
function hexColor(value: string): Rgba | null {
  if (!/^#[0-9a-f]{6}$/i.test(value)) return null
  const byte = (at: number): number => parseInt(value.slice(at, at + 2), 16)
  return [byte(1), byte(3), byte(5), 1]
}

/** `rgba(r, g, b, a)` as numbers, or null. */
function rgbaColor(value: string): Rgba | null {
  const parts = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value)
  if (parts === null) return null
  return [Number(parts[1]), Number(parts[2]), Number(parts[3]), Number(parts[4])]
}

/** A colour value as numbers, or null when the value is not a colour this guard reads. */
function color(raw: string, all: Map<string, string>): Rgba | null {
  const value = follow(raw, all)
  if (value === 'transparent') return [0, 0, 0, 0]
  const mixed = /^color-mix\(in srgb, (\S+) (\d+)%, (\S+)\)$/.exec(value)
  if (mixed === null) return hexColor(value) ?? rgbaColor(value)
  const [, first = '', percent = '', second = ''] = mixed
  const x = color(first, all)
  const y = color(second, all)
  if (x === null || y === null) throw new Error(`css: cannot mix ${value}`)
  return mix(x, y, Number(percent) / 100)
}

/** A CSS token as the snapshot writes it: hex (with alpha when not opaque), a number for `<n>px`
 *  and `<n>`, else the text. */
export function resolved(raw: string, all: Map<string, string>): string | number {
  const rgba = color(raw, all)
  if (rgba !== null) {
    const bytes = [rgba[0], rgba[1], rgba[2], rgba[3] * 255].map(Math.round)
    const hex = bytes.map((n) => n.toString(16).padStart(2, '0')).join('')
    return `#${hex.endsWith('ff') ? hex.slice(0, 6) : hex}`
  }
  const value = follow(raw, all)
  const number = /^(-?[\d.]+)(?:px)?$/.exec(value)?.[1]
  return number === undefined ? value : Number(number)
}

interface Drift {
  missingInCss: string[]
  missingInDesign: string[]
  mismatched: string[]
  staleRename: string[]
}

export function tokenDrift(
  design: Record<string, string | number>,
  css: Map<string, string>,
  rename: Record<string, string>
): Drift {
  const drift: Drift = {
    missingInCss: [],
    missingInDesign: [],
    mismatched: [],
    staleRename: Object.keys(rename).filter(
      (name) => design[name] === undefined || rename[name] === `--${name}`
    )
  }
  const claimed = new Set<string>()
  for (const [name, value] of Object.entries(design)) {
    const prop = rename[name] ?? `--${name}`
    claimed.add(prop)
    const raw = css.get(prop)
    if (raw === undefined) {
      drift.missingInCss.push(prop)
      continue
    }
    const inCss = resolved(raw, css)
    if (inCss !== value) drift.mismatched.push(`${prop}: design ${value}, css ${inCss}`)
  }
  drift.missingInDesign = [...css.keys()].filter((prop) => !claimed.has(prop))
  return drift
}

const clean: Drift = { missingInCss: [], missingInDesign: [], mismatched: [], staleRename: [] }

describe('cssTokens', () => {
  it('reads top-level :root only, never a comment, another selector or a nested override', () => {
    const css = [
      '/* --fake: 1px; */ :root { --ink: #1f2933; }',
      '.dark { --ink: #000000; }',
      '@media (min-width: 1px) { :root { --ink: #000000; } }'
    ].join('\n')
    expect([...cssTokens(css)]).toEqual([['--ink', '#1f2933']])
  })

  it('throws on a token declared twice', () => {
    expect(() => cssTokens(':root { --a: 1px; --a: 2px; }')).toThrow(/twice/)
  })
})

describe('resolved', () => {
  const all = new Map([
    ['--black', '#000000'],
    ['--alias', 'var(--black)'],
    ['--step', '4px'],
    ['--loop', 'var(--loop)']
  ])

  it.each([
    ['#A1B2C3', '#a1b2c3'],
    ['rgba(255, 0, 0, 0.5)', '#ff000080'],
    ['color-mix(in srgb, #ffffff 40%, var(--alias))', '#666666'],
    ['color-mix(in srgb, #ffffff 10%, transparent)', '#ffffff1a'],
    ['var(--step)', 4],
    ['1.3', 1.3],
    ['150ms', '150ms']
  ])('%s → %s', (value, expected) => {
    expect(resolved(value, all)).toBe(expected)
  })

  it('throws on an unknown name and on a loop', () => {
    expect(() => resolved('var(--gone)', all)).toThrow(/--gone/)
    expect(() => resolved('var(--loop)', all)).toThrow(/--loop/)
  })
})

describe('tokenDrift', () => {
  const css = new Map([
    ['--ink', '#1f2933'],
    ['--gap', '8px']
  ])

  it('is clean when both sides agree, one name mapped', () => {
    expect(tokenDrift({ ink: '#1f2933', space: 8 }, css, { space: '--gap' })).toEqual(clean)
  })

  it('flags each kind of drift', () => {
    expect(tokenDrift({ ink: '#000000', gone: 1 }, css, { old: '--gap' })).toEqual({
      missingInCss: ['--gone'],
      missingInDesign: ['--gap'],
      mismatched: ['--ink: design #000000, css #1f2933'],
      staleRename: ['old']
    })
  })
})

describe('design snapshot', () => {
  const variable = (type: string, ...values: unknown[]): object => ({ name: 'x', type, values })
  const read = (...variables: object[]): unknown =>
    snapshotOf({ variables, components: [] }, 'sha').tokens

  it('keeps the alpha of a colour, rounds 32-bit floats and sorts the components', () => {
    expect(read(variable('COLOR', { r: 1, g: 1, b: 1, a: 0.549 }))).toEqual({ x: '#ffffff8c' })
    expect(read(variable('COLOR', { r: 0, g: 0, b: 0, a: 1 }))).toEqual({ x: '#000000' })
    expect(read(variable('FLOAT', 1.2999999523162842))).toEqual({ x: 1.3 })
    const components = ['Card', 'Button/Primary'].map((name) => ({ name, type: 'COMPONENT' }))
    expect(snapshotOf({ variables: [], components }, 'sha').components).toEqual([
      'Button/Primary',
      'Card'
    ])
  })

  it('throws on a second mode, an alias, a repeated name, a component set and an unknown shape', () => {
    expect(() => read(variable('FLOAT', 1, 2))).toThrow(/mode/)
    expect(() => read(variable('COLOR', { type: 'VARIABLE_ALIAS', id: '1:2' }))).toThrow(/read/)
    expect(() => read(variable('FLOAT', 1), variable('FLOAT', 1))).toThrow(/two variables/)
    const set = { name: 'Chip', type: 'COMPONENT_SET' }
    expect(() => snapshotOf({ variables: [], components: [set] }, 'sha')).toThrow(/component set/)
    expect(() => snapshotOf({ nodes: [] }, 'sha')).toThrow(/list/)
  })

  it('is refused when the .fig is not the file it was made from', () => {
    const fig = Buffer.from('fig')
    const sha256 = createHash('sha256').update(fig).digest('hex')
    const json = { sha256, tokens: {}, components: [] }
    expect(parseDesign(json, fig)).toEqual(json)
    expect(() => parseDesign(json, Buffer.from('changed'))).toThrow(/design:snapshot/)
  })
})

describe('design-tokens guard', () => {
  // Read inside the test: a parse failure is one red test with its message, not a crashed file.
  it('the design file and the CSS hold the same tokens (add the missing one on the other side)', () => {
    const { tokens } = readDesign()
    const css = cssTokens(THEME_FILES.map((f) => readFileSync(f, 'utf8')).join('\n'))
    expect(Object.keys(tokens).length).toBeGreaterThan(0)
    expect(css.size).toBeGreaterThan(0)
    expect(tokenDrift(tokens, css, readDesignMap().tokens)).toEqual(clean)
  })
})
