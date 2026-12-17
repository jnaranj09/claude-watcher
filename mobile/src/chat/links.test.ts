// `parseLink` against the WHATWG parser (Node's `URL`): what it accepts, it serializes exactly as
// `new URL` does, so the phone (whose global `URL` is React Native's regex shim) shows and opens
// the same host and URL a browser would (spec "Phone" Links, I13, T-P16).
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseLink } from './links'

function whatwg(href: string): { host: string; href: string } | null {
  try {
    const u = new URL(href)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return { host: u.host, href: u.href }
  } catch {
    return null
  }
}

describe('parseLink', () => {
  it.each([
    'http://x',
    'HTTPS://x',
    'https://Example.COM:443/a/./b/../c?q=1 2#frag ment',
    'http://example.com:80',
    'http://example.com:0080/x',
    'https://example.com:8443/',
    'https://good.example\\@evil.example',
    'https:\\\\example.com\\a\\b',
    'http:example.com/x',
    '  https://example.com/\tpath\n  ',
    'https://example.com/ü/é?ä#ö',
    'https://example.com/%zz/%2e%2E/x',
    'https://example.com/a/..',
    'https://example.com/a/.',
    'https://example.com?a',
    'https://example.com#',
    'https://192.168.0.1/x',
    'https://a_b.example/'
  ])('%s: equals new URL', (href) => {
    const got = parseLink(href)
    expect(got).not.toBeNull()
    expect(got).toEqual(whatwg(href))
  })

  it.each([
    'javascript:alert(1)',
    ' javascript:alert(1)',
    'intent://x',
    'file:///etc/passwd',
    'httpx://x',
    'mailto:a@b',
    'https://user:pass@example.com/',
    'https://[::1]/',
    'https://0x7f.1/',
    'https://127.1/',
    'https://xn--80ak6aa92e.com/',
    'https://exämple.com/',
    'https://ex%41mple.com/',
    'https://example.com:99999/',
    'https://',
    'https:///'
  ])('%s: refused (drawn as text)', (href) => {
    expect(parseLink(href)).toBeNull()
  })

  it('anything it accepts is what new URL gives (property)', () => {
    const piece = fc.constantFrom(
      'a',
      'B',
      '0',
      '9',
      '.',
      '..',
      '/',
      '\\',
      '?',
      '#',
      '@',
      ':',
      '%',
      '%2e',
      '-',
      '_',
      ' ',
      '\t',
      '"',
      '<',
      '>',
      '`',
      "'",
      '{',
      '}',
      '^',
      '|',
      'é',
      '😀',
      '\u0000',
      '\u007f',
      '80',
      '443'
    )
    const href = fc
      .tuple(
        fc.constantFrom('http:', 'https:', 'HTTP:', 'hTtPs:'),
        fc.constantFrom('', '/', '//', '\\\\', '///'),
        fc.array(piece, { maxLength: 24 })
      )
      .map(([scheme, slashes, rest]) => scheme + slashes + rest.join(''))
    fc.assert(
      fc.property(href, (h) => {
        const got = parseLink(h)
        if (got !== null) expect(got).toEqual(whatwg(h))
      }),
      { numRuns: 5000 }
    )
  })
})
