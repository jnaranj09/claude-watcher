// Invariants A3 (helper part) and A5 of the RPMS metrics adoption (spec 2026-12-10): the guards'
// report helper writes nothing without METRICS_DIR, and only a valid count report with it.
import { describe, it, expect, afterEach } from 'vitest'
import fc from 'fast-check'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REPORT_NAMES, writeMetricsReport } from '../support/metricsReport'

const dirs: string[] = []
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'metrics-report-'))
  dirs.push(d)
  return d
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('A3 no METRICS_DIR, no write', () => {
  it.each([{}, { METRICS_DIR: '' }])('env %j writes nothing', (env) => {
    const d = tempDir()
    expect(writeMetricsReport('threats', { value: 1, total: 2 }, { ...env, PWD: d })).toBe(false)
    expect(readdirSync(d)).toEqual([])
  })
})

describe('A5 only a valid count report is written', () => {
  it('names are the three fixed report names', () => {
    expect([...REPORT_NAMES]).toEqual(['suppressions-eslint', 'suppressions-stylelint', 'threats'])
  })

  it('writes iff value and total are integers, value >= 0 and total >= value', () => {
    const num = fc.oneof(
      fc.integer({ min: -5, max: 50 }),
      fc.double({ min: -5, max: 50, noNaN: true })
    )
    fc.assert(
      fc.property(
        fc.constantFrom(...REPORT_NAMES),
        num,
        fc.option(num, { nil: undefined }),
        (name, value, total) => {
          const d = tempDir()
          const report = total === undefined ? { value } : { value, total }
          const valid =
            Number.isInteger(value) &&
            value >= 0 &&
            (total === undefined || (Number.isInteger(total) && total >= value))
          expect(writeMetricsReport(name, report, { METRICS_DIR: d })).toBe(valid)
          const file = join(d, `${name}.json`)
          const written: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
          expect({ files: readdirSync(d), written }).toEqual(
            // The file holds the report's JSON: -0 is written as 0 (fast-check draws -0; owner, 2026-12-10).
            valid
              ? { files: [`${name}.json`], written: JSON.parse(JSON.stringify(report)) as unknown }
              : { files: [], written: null }
          )
        }
      ),
      { numRuns: 200 }
    )
  })
})
