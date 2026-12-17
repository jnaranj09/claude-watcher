// A chat link's `href`, parsed once (spec 2026-12-16 "Phone" Links; D29, E18, I13). Only `http:`
// and `https:` links are tappable; the sheet shows `host` and `href`, and `Open link` opens that
// same `href`, never the raw text.
//
// Why not the global `URL`: on the phone it is React Native's regex shim
// (`react-native/Libraries/Blob/URL.js`), not a WHATWG parser. It keeps `HTTPS:` upper case and
// reads `https://good.example\@evil.example` as host `evil.example`, while a browser opens
// `good.example`: the sheet would name one host and the browser go to another. So this is a small
// WHATWG parser for http(s) only: what it accepts, it serializes exactly as `new URL` does
// (`links.test.ts` compares the two under Node), and the shapes it does not model are refused
// (drawn as plain text): user info (`a@b`), IPv6, a `%` or non-ASCII host, `xn--` labels, and
// number-like hosts other than plain dotted IPv4.

export interface ParsedLink {
  /** `u.host`: the lower-case host name, plus `:port` when it is not the scheme's default. */
  host: string
  /** `u.href`: what the sheet shows and what `Open link` opens. */
  href: string
}

const DEFAULT_PORT: Record<'http' | 'https', string> = { http: '80', https: '443' }

/** WHATWG percent-encode: every code point above U+007E and below U+0021, plus `extra`. Null when
 *  the text holds a lone surrogate (refused rather than turned into U+FFFD). */
function encode(text: string, extra: string): string | null {
  let out = ''
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 0xd800 && code <= 0xdfff) return null
    // `encodeURIComponent` leaves `'` alone, so ASCII is encoded by hand; above it, its UTF-8
    // bytes are what WHATWG writes too.
    if (code > 0x7e) out += encodeURIComponent(ch)
    else if (code <= 0x20 || extra.includes(ch)) {
      out += `%${code.toString(16).toUpperCase().padStart(2, '0')}`
    } else out += ch
  }
  return out
}

const PATH_EXTRA = '"<>`{}^'
const QUERY_EXTRA = `"<>'`
const FRAGMENT_EXTRA = '"<>`'

const SINGLE_DOT = /^(\.|%2e)$/i
const DOUBLE_DOT = /^(\.|%2e)(\.|%2e)$/i

/** The host part: lower case, letters, digits, `-`, `_` and `.`; a number-like last label only as
 *  plain dotted IPv4 (WHATWG reads `0x7f.1` as `127.0.0.1`; refused rather than modelled). */
function parseHost(raw: string): string | null {
  if (raw === '' || !/^[A-Za-z0-9._-]+$/.test(raw)) return null
  const host = raw.toLowerCase()
  const labels = host.split('.')
  if (labels.some((label) => label.startsWith('xn--'))) return null
  const last =
    labels[labels.length - 1] === '' ? labels[labels.length - 2] : labels[labels.length - 1]
  if (last !== undefined && /^(0x[0-9a-f]*|[0-9]+)$/.test(last)) {
    const ipv4 =
      /^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$/
    const m = ipv4.exec(host)
    if (m === null || m.slice(1).some((part) => Number(part) > 255)) return null
  }
  return host
}

/** WHATWG path state for a special URL: `\` is `/`, `.` and `..` segments resolve. */
function parsePath(raw: string): string | null {
  const segments = raw.replace(/\\/g, '/').split('/')
  // The first segment is what precedes the leading slash: empty, or the whole path when there was
  // no slash (only an empty path reaches here that way).
  segments.shift()
  const path: string[] = []
  for (let i = 0; i < segments.length; i += 1) {
    const isLast = i === segments.length - 1
    const encoded = encode(segments[i] ?? '', PATH_EXTRA)
    if (encoded === null) return null
    if (DOUBLE_DOT.test(encoded)) {
      path.pop()
      if (isLast) path.push('')
    } else if (SINGLE_DOT.test(encoded)) {
      if (isLast) path.push('')
    } else path.push(encoded)
  }
  return `/${path.join('/')}`
}

export function parseLink(input: string): ParsedLink | null {
  // eslint-disable-next-line no-control-regex -- WHATWG strips C0 controls and spaces at the ends
  const text = input.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '').replace(/[\t\n\r]/g, '')
  const scheme = /^(https?):/i.exec(text)
  if (scheme === null) return null
  const name = (scheme[1] ?? '').toLowerCase() as 'http' | 'https'
  const rest = text.slice(scheme[0].length).replace(/^[/\\]+/, '')
  const authorityEnd = rest.search(/[/\\?#]/)
  const authority = authorityEnd === -1 ? rest : rest.slice(0, authorityEnd)
  const tail = authorityEnd === -1 ? '' : rest.slice(authorityEnd)
  if (authority.includes('@') || authority.startsWith('[')) return null

  const colon = authority.indexOf(':')
  const host = parseHost(colon === -1 ? authority : authority.slice(0, colon))
  if (host === null) return null
  let port = colon === -1 ? '' : authority.slice(colon + 1)
  if (port !== '') {
    if (!/^[0-9]+$/.test(port) || Number(port) > 65535) return null
    port = String(Number(port))
    if (port === DEFAULT_PORT[name]) port = ''
  }

  const hash = tail.indexOf('#')
  const beforeHash = hash === -1 ? tail : tail.slice(0, hash)
  const fragment = hash === -1 ? null : encode(tail.slice(hash + 1), FRAGMENT_EXTRA)
  const mark = beforeHash.indexOf('?')
  const query = mark === -1 ? null : encode(beforeHash.slice(mark + 1), QUERY_EXTRA)
  const path = parsePath(mark === -1 ? beforeHash : beforeHash.slice(0, mark))
  if (path === null) return null
  if (hash !== -1 && fragment === null) return null
  if (mark !== -1 && query === null) return null

  const fullHost = port === '' ? host : `${host}:${port}`
  const href =
    `${name}://${fullHost}${path}` +
    (query === null ? '' : `?${query}`) +
    (fragment === null ? '' : `#${fragment}`)
  return { host: fullHost, href }
}
