// The generated page runs inside a WebView with no network: one self-contained file, nothing loaded
// from anywhere, and a CSP that allows only what is inline.
import { describe, expect, it } from 'vitest'
import { buildTerminalHtml } from './build-terminal-html.mjs'

describe('terminal.html', () => {
  it('inlines xterm.js and its CSS and loads nothing from outside', async () => {
    const html = await buildTerminalHtml()
    expect(html).toContain('.xterm') // xterm.css
    expect(html).toContain('createTerminal') // the bundled page script
    expect(html).not.toMatch(/<script[^>]*\ssrc=/i)
    expect(html).not.toMatch(/<link[^>]*rel=["']stylesheet/i)
    expect(html).not.toMatch(/\b(?:src|href)=["']https?:/i)
  })

  it('carries a CSP with no network source', async () => {
    const html = await buildTerminalHtml()
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? ''
    expect(csp).toContain("default-src 'none'")
    expect(csp).not.toMatch(/https?:|\*/)
  })
})
