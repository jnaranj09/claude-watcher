// Liquid Glass's Scripted band (ADR 0005): by default the band reaches over the card's clear 3px
// left spine. Under reduced transparency and more contrast the card's border is one rim on every
// side (1px, 1.5px), so the band must sit inside that rim, or it sticks out past the card's left
// edge by the difference (F18 final review F16).
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'

const THEME = resolve(__dirname, '../../../docs/themes/examples/liquid-glass/theme.css')

/** The body of the one `@media <query> { … }` block, braces matched. */
function mediaBlock(css: string, query: string): string {
  const start = css.indexOf(`@media ${query}`)
  expect(start, `no @media ${query}`).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i)
  }
  throw new Error(`unclosed @media ${query}`)
}

/** The declarations of the first rule in `block` whose selector is exactly `selector`. */
function ruleBody(block: string, selector: string): string {
  const noComments = block.replace(/\/\*[\s\S]*?\*\//g, '')
  const re = /([^{}]+)\{([^{}]*)\}/g
  for (let m = re.exec(noComments); m !== null; m = re.exec(noComments)) {
    if (m[1]?.trim() === selector) return (m[2] ?? '').replace(/\s+/g, ' ')
  }
  throw new Error(`no ${selector} rule`)
}

describe('Liquid Glass Scripted band under the accessibility media', () => {
  const css = readFileSync(THEME, 'utf8')

  it.each([
    ['(prefers-reduced-transparency: reduce)', '1px'],
    ['(prefers-contrast: more)', '1.5px']
  ])('%s: the band sits inside the %s rim, not over a 3px spine', (query, rim) => {
    const block = mediaBlock(css, query)
    // The card's border in this block is the rim the band must respect.
    expect(ruleBody(block, ':root [data-glass][data-glass][data-glass]')).toMatch(
      new RegExp(`border: ${rim.replace('.', '\\.')} solid`)
    )
    const band = ruleBody(block, ':root [data-scripted-band]')
    expect(band).toContain('margin-left: calc(-1 * var(--inset-card-x));')
    expect(band).toContain('padding-left: var(--inset-card-x);')
    expect(band).toContain(`calc(var(--card-radius) - ${rim})`)
    expect(band).not.toContain('3px')
  })
})
