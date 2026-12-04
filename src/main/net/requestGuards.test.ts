import { describe, it, expect } from 'vitest'
import { bearerMatches, bearerToken, hasOriginHeader, secretsEqual } from './requestGuards'

describe('requestGuards', () => {
  it('bearerToken reads the token of a Bearer header and nothing else', () => {
    expect(bearerToken('Bearer abc')).toBe('abc')
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken(undefined)).toBeNull()
  })

  it('secretsEqual compares two secrets of any length', () => {
    expect(secretsEqual('abc', 'abc')).toBe(true)
    expect(secretsEqual('abc', 'abd')).toBe(false)
    expect(secretsEqual('abc', 'abcdef')).toBe(false)
    expect(secretsEqual('', 'x')).toBe(false)
  })

  it('bearerMatches needs the Bearer scheme and the exact token', () => {
    expect(bearerMatches('Bearer tok', 'tok')).toBe(true)
    expect(bearerMatches('Bearer tok2', 'tok')).toBe(false)
    expect(bearerMatches('Basic tok', 'tok')).toBe(false)
    expect(bearerMatches('tok', 'tok')).toBe(false)
    expect(bearerMatches(undefined, 'tok')).toBe(false)
  })

  it('hasOriginHeader is true for any Origin header, even an empty one', () => {
    expect(hasOriginHeader({ origin: 'https://evil.example' })).toBe(true)
    expect(hasOriginHeader({ origin: '' })).toBe(true)
    expect(hasOriginHeader({})).toBe(false)
  })
})
