// The desktop reads a tag write refusal out of Electron's wrapped message by substring (spec
// 2026-12-10 "Desktop renderer"). That is only safe while no key of a map contains another key, so
// this pins it, and pins that the match finds the code inside the real wrapped shape.
import { describe, expect, it } from 'vitest'
import { LIVE_TAG_REFUSAL_COPY, PAST_TAG_REFUSAL_COPY } from '../../../shared/copy/tagTerms'
import { tagRefusalCode } from './tagRefusalCopy'

const wrapped = (code: string): Error =>
  new Error(`Error invoking remote method 'x': Error: ${code}`)

describe('tag refusal copy maps', () => {
  it.each([
    ['Past', PAST_TAG_REFUSAL_COPY],
    ['Live', LIVE_TAG_REFUSAL_COPY]
  ])('no key of the %s map contains another key', (_label, copy) => {
    const keys = Object.keys(copy)
    const nested = keys.flatMap((a) => keys.filter((b) => a !== b && a.includes(b)))
    expect(nested).toEqual([])
  })
})

describe('tagRefusalCode', () => {
  it.each([
    ['tag_not_found', PAST_TAG_REFUSAL_COPY],
    ['session_not_found', PAST_TAG_REFUSAL_COPY],
    ['already_open', PAST_TAG_REFUSAL_COPY],
    ['store_write_failed', PAST_TAG_REFUSAL_COPY],
    ['tag_not_found', LIVE_TAG_REFUSAL_COPY],
    ['session_not_found', LIVE_TAG_REFUSAL_COPY]
  ])('finds %s inside the wrapped message', (code, copy) => {
    expect(tagRefusalCode(wrapped(code), copy)).toBe(code)
  })

  it('a longer key wins over a shorter key it contains', () => {
    const copy = { not_found: 'short', tag_not_found: 'long' }
    expect(tagRefusalCode(wrapped('tag_not_found'), copy)).toBe('tag_not_found')
  })

  it.each([
    ['an unmapped code', wrapped('tag_out_of_scope')],
    ['a value that is not an Error', 'tag_not_found']
  ])('%s gives null', (_label, err) => {
    expect(tagRefusalCode(err, PAST_TAG_REFUSAL_COPY)).toBeNull()
  })
})
