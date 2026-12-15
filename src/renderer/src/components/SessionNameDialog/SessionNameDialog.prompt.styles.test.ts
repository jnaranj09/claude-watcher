// The template prompt block's spacing and preview look (final review of F8, design.md): the
// divider keeps 8px each side, the first label after it adds no section gap, the preview sits a
// field step above the first value's label, and its fill differs from the panel's in every theme.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cssRule } from '../../test/cssRule'

const FILE = 'components/SessionNameDialog/SessionNameDialog.module.css'

describe('SessionNameDialog prompt block styles', () => {
  it('the divider pulls the panel gap down to 8px on each side', () => {
    expect(cssRule(FILE, '.divider')).toMatch(
      /margin-block: calc\(var\(--gap-inline\) - var\(--gap-section\)\);/
    )
  })

  it('the first label after the divider has no top margin', () => {
    expect(cssRule(FILE, '.prompt > :first-child')).toMatch(/margin-top: 0;/)
  })

  it('the preview has no margin of its own and the well fill, not the panel-like surface', () => {
    const preview = cssRule(FILE, '.preview')
    expect(preview).toMatch(/margin: 0;/)
    expect(preview).toMatch(/background: var\(--bg-inset\);/)
  })

  it.each(['paper', 'liquid-glass', 'builtin-dark'])(
    "the well fill differs from the panel's raised fill in %s",
    (theme) => {
      const json = JSON.parse(
        readFileSync(
          resolve(__dirname, `../../../../../docs/themes/examples/${theme}/theme.json`),
          'utf8'
        )
      ) as { tokens: Record<string, string> }
      expect(json.tokens['bg-inset']).toBeDefined()
      expect(json.tokens['bg-inset']).not.toBe(json.tokens['bg-surface-raised'])
    }
  )
})
