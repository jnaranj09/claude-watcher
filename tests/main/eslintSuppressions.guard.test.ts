// The test-lint budget (spec 2026-10-15 testing standards). `eslint-suppressions.json` holds the
// test-rule violations that existed when the rules landed. ESLint fails on a new violation and on
// a stale suppression for a file it still lints. It does not see an entry for a deleted or moved
// path; only this pin catches that (`--prune-suppressions` removes it). Nothing in ESLint stops a
// re-run of `--suppress-all` from hiding new violations, so this guard pins the total, matched
// EXACTLY: it can only fall, and a fix lowers PINNED_TOTAL in the same commit.
// Limit: the pin stops the total from rising, not a swap (fix N, add N, re-suppress). A swap shows
// as a count going UP or a NEW entry in the `eslint-suppressions.json` diff (review rejects it: no
// count there ever goes up), unless the fix and the new hit share a file and rule; then only the
// source diff shows it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { writeMetricsReport } from '../support/metricsReport'

const FILE = resolve(__dirname, '../../eslint-suppressions.json')

/** Measured when the test rules landed; raised once (owner, 2026-11-23) by the 18 jsx-a11y hits
 *  that existed when that rule landed, and raised once (owner, 2026-11-24) by the 125 complexity
 *  hits that existed when the complexity cap landed. Only ever lowered. */
const PINNED_TOTAL = 1396

/** Sum of every `count` in an ESLint bulk-suppressions file; throws on any other shape. */
export function suppressionTotal(json: unknown): number {
  if (typeof json !== 'object' || json === null) throw new Error('suppressions: not an object')
  let total = 0
  for (const rules of Object.values(json)) {
    if (typeof rules !== 'object' || rules === null) throw new Error('suppressions: bad file entry')
    for (const entry of Object.values(rules)) {
      const count: unknown =
        typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'count') : undefined
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1)
        throw new Error('suppressions: bad count')
      total += count
    }
  }
  return total
}

describe('suppressionTotal', () => {
  it('sums every count', () => {
    expect(
      suppressionTotal({
        'a.test.ts': { 'vitest/x': { count: 2 }, 'vitest/y': { count: 1 } },
        'b.test.ts': { 'vitest/x': { count: 4 } }
      })
    ).toBe(7)
  })
  it('throws on a shape it does not know', () => {
    expect(() => suppressionTotal({ 'a.test.ts': { 'vitest/x': { n: 2 } } })).toThrow(/bad count/)
  })
})

describe('eslint-suppressions.json budget', () => {
  it('total equals PINNED_TOTAL (it may only fall; lower the pin with the fix)', () => {
    expect(suppressionTotal(JSON.parse(readFileSync(FILE, 'utf8')))).toBe(PINNED_TOTAL)
    writeMetricsReport('suppressions-eslint', {
      value: suppressionTotal(JSON.parse(readFileSync(FILE, 'utf8')))
    })
  })
})
