// RPMS metric `sec.threats_checked` (bootstrap T20, ruling R22).
// value: rows with at least one check reference (test:, file:, npm:, ci:) and no reference with a
// problem. total: every row except an `accepted:` or `out of scope:` decision that has no check
// reference. `manual:` and `gap:` are not checks, so such rows stay in total.

const CHECKS = new Set(['test', 'file', 'npm', 'ci'])
const DECISIONS = new Set(['accepted', 'out of scope'])

const typeOf = (ref: string): string => ref.slice(0, Math.max(0, ref.indexOf(':'))).trim()

export function threatCount(
  rows: readonly { covered: string }[],
  split: (covered: string) => string[],
  problemOf: (ref: string) => string | null
): { value: number; total: number } {
  let value = 0
  let total = 0
  for (const row of rows) {
    const refs = split(row.covered)
    const types = refs.map(typeOf)
    const hasCheck = types.some((t) => CHECKS.has(t))
    if (!hasCheck && types.some((t) => DECISIONS.has(t))) continue
    total++
    if (hasCheck && refs.every((r) => problemOf(r) === null)) value++
  }
  return { value, total }
}
