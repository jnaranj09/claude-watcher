// The card box (F18 Task 9, fix round 1): the card's padding, line gap and radius are custom
// properties `.root` owns and the Scripted band reads, so a theme that re-spaces the card moves the
// band with it. Paper (a bundled theme) sets those properties, never the raw padding / gap /
// radius that would leave the band an inset chip.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { cssRule, cssRules } from '../../test/cssRule'

const SHEET = 'components/SessionCard/SessionCard.module.css'

describe('SessionCard: one owner for the card box', () => {
  it('.root defines the box properties and lays itself out from them', () => {
    const root = cssRule(SHEET, '.root')
    expect(root).toMatch(/--inset-card-y:\s*var\(--inset-card\)/)
    expect(root).toMatch(/--inset-card-x:\s*var\(--inset-card\)/)
    expect(root).toMatch(/--gap-card-stack:\s*var\(--gap-row\)/)
    expect(root).toMatch(/--card-radius:\s*var\(--rounded-md\)/)
    expect(root).toMatch(/(^|;)\s*padding:\s*var\(--inset-card-y\) var\(--inset-card-x\)/)
    expect(root).toMatch(/(^|;)\s*gap:\s*var\(--gap-card-stack\)/)
    expect(root).toMatch(/border-radius:\s*var\(--card-radius\)/)
  })

  it('the band hands back the card box it sits in (margins, padding, corners)', () => {
    const band = cssRule(SHEET, '.scriptedBand').replace(/\s+/g, ' ')
    expect(band).toMatch(
      /margin: calc\(-1 \* var\(--inset-card-y\)\) calc\(-1 \* var\(--inset-card-x\)\) calc\(var\(--inset-card-y\) - var\(--gap-card-stack\)\)/
    )
    expect(band).toMatch(/padding: var\(--inset-compact-y\) var\(--inset-card-x\)/)
    expect(band).toMatch(/border-radius: [^;]*var\(--card-radius\)/)
  })

  it('Paper re-spaces the card through the box properties, not raw padding, gap or radius', () => {
    const css = readFileSync(
      join(process.cwd(), 'docs/themes/examples/paper/theme.css'),
      'utf8'
    ).replace(/\/\*[\s\S]*?\*\//g, '')
    const card = cssRules(css).filter((r) => r.selectors.includes("[data-glass='card']"))
    expect(card).toHaveLength(1)
    const body = card[0]?.body ?? ''
    expect(body).toMatch(/--inset-card-y:/)
    expect(body).toMatch(/--inset-card-x:/)
    expect(body).toMatch(/--gap-card-stack:/)
    expect(body).toMatch(/--card-radius:/)
    expect(body).not.toMatch(/(^|[;\s])(padding|gap|border-radius)\s*:/)
  })
})
