// RPMS metrics (bootstrap T20): zizmor's SARIF gives paths relative to the scanned `.github` folder
// (`workflows/ci.yml`), while run.mjs's allow-list ids use `.github/workflows/ci.yml` (checked on
// zizmor's pinned image, 2026-12-10). An allowed finding must still be suppressed.
import { describe, it, expect } from 'vitest'
import { toMetricsSarif } from '../../security/metricsSarif.mjs'

interface Result {
  suppressions?: unknown[]
}

const zizmorSarif = (uri: string): unknown => ({
  version: '2.1.0',
  runs: [
    {
      tool: { driver: { name: 'zizmor' } },
      results: [
        { ruleId: 'artipacked', locations: [{ physicalLocation: { artifactLocation: { uri } } }] }
      ]
    }
  ]
})

const suppressed = (doc: unknown): boolean[] =>
  (doc as { runs: { results: Result[] }[] }).runs
    .flatMap((r) => r.results)
    .map((r) => (r.suppressions ?? []).length > 0)

describe('zizmor allow ids from SARIF paths', () => {
  it('a path relative to .github matches the allow id with the .github/ prefix', () => {
    const allowed = new Set(['artipacked:.github/workflows/ci.yml'])
    expect(suppressed(toMetricsSarif('zizmor', zizmorSarif('workflows/ci.yml'), allowed))).toEqual([
      true
    ])
  })

  it('a different workflow stays open', () => {
    const allowed = new Set(['artipacked:.github/workflows/ci.yml'])
    expect(
      suppressed(toMetricsSarif('zizmor', zizmorSarif('workflows/other.yml'), allowed))
    ).toEqual([false])
  })
})
