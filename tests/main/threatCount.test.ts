// Invariant A10 of the RPMS metrics adoption (spec 2026-12-10, ruling R22): which threat rows count
// as checked (value) and which count at all (total).
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { threatCount } from '../support/threatCount'

// A local splitter for these plain fixtures: importing the guard test file would run the guard's own
// tests again in this file (vitest registers them per importer; owner, 2026-12-10).
const splitRefs = (covered: string): string[] =>
  covered
    .split('; ')
    .map((r) => r.trim())
    .filter((r) => r !== '')

const ok = (): null => null
const bad = (ref: string): string | null => (ref === 'test:broken' ? 'missing' : null)

describe('A10 threatCount', () => {
  it.each([
    ['test:a', { value: 1, total: 1 }],
    ['file:x; npm:y; ci:w/j', { value: 1, total: 1 }],
    ['accepted: a reason', { value: 0, total: 0 }],
    ['out of scope: a reason', { value: 0, total: 0 }],
    ['manual: a reason', { value: 0, total: 1 }],
    ['gap: a hole', { value: 0, total: 1 }],
    ['accepted: a reason; test:a', { value: 1, total: 1 }],
    ['test:broken', { value: 0, total: 1 }],
    ['test:a; test:broken', { value: 0, total: 1 }]
  ])('%s → %j', (covered, want) => {
    expect(threatCount([{ covered }], splitRefs, bad)).toEqual(want)
  })

  it('0 <= value <= total <= rows', () => {
    const ref = fc.constantFrom(
      'test:a',
      'file:x',
      'npm:y',
      'ci:w/j',
      'accepted: r',
      'out of scope: r',
      'manual: r',
      'gap: r',
      'test:broken'
    )
    const row = fc
      .array(ref, { minLength: 1, maxLength: 4 })
      .map((refs) => ({ covered: refs.join('; ') }))
    fc.assert(
      fc.property(fc.array(row, { maxLength: 30 }), fc.boolean(), (rows, strict) => {
        const { value, total } = threatCount(rows, splitRefs, strict ? bad : ok)
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(total)
        expect(total).toBeLessThanOrEqual(rows.length)
      })
    )
  })
})
