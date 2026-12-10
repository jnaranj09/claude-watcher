// RPMS metrics (bootstrap T20; final review 2026-12-10): a metrics write never changes the gate's
// result. A missing or unwritable run folder only loses the report; the scan's own verdict stands.
// Also: the "all scans ran" decision counts distinct tools, and a broken SARIF text is not a crash.
import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../../tools/crap/crap.mjs'
import { parseSarifText, sarifComplete, writeMetricsSarif } from '../../security/metricsSarif.mjs'

const MISSING = '/nonexistent-metrics-dir/run'

describe('crap.mjs: a failed metrics write keeps the exit code', () => {
  it('same exit code and findings as without METRICS_DIR, plus one warning', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crap-never-blocks-'))
    try {
      const cov = join(dir, 'cov.lcov')
      const fns = join(dir, 'fn.json')
      writeFileSync(cov, 'SF:a/x.py\nDA:1,1\nDA:2,0\nDA:3,0\nDA:4,0\nend_of_record\n')
      writeFileSync(fns, JSON.stringify([{ file: 'a/x.py', name: 'f', start: 1, end: 4, cc: 8 }]))
      const run = (env: NodeJS.ProcessEnv): { code: number; out: string[]; err: string[] } => {
        const out: string[] = []
        const err: string[] = []
        const code = main(
          ['--functions', fns, '--coverage', cov, '--limit', '40'],
          { out: (s: string) => out.push(s), err: (s: string) => err.push(s) },
          env
        )
        return { code, out, err }
      }
      const plain = run({})
      const broken = run({ METRICS_DIR: MISSING })
      expect({ code: broken.code, out: broken.out }).toEqual({ code: plain.code, out: plain.out })
      expect(broken.err).toHaveLength(1)
      expect(broken.err[0]).toMatch(/^crap: metrics report not written/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('writeMetricsSarif never throws', () => {
  it.each([true, false])('missing run folder, allGreen %s → []', (allGreen) => {
    expect(writeMetricsSarif({ METRICS_DIR: MISSING }, new Map([['trivy', {}]]), allGreen)).toEqual(
      []
    )
  })
})

describe('sarifComplete counts distinct tools', () => {
  const ALL = ['gitleaks', 'trivy', 'semgrep', 'zizmor']
  it.each([
    [ALL, false, true],
    [ALL, true, false],
    [['trivy', 'semgrep'], false, false],
    [['gitleaks', 'gitleaks', 'gitleaks', 'gitleaks'], false, false],
    [['zizmor', 'semgrep', 'trivy', 'gitleaks', 'trivy'], false, true]
  ])('tools %j, red %s → %s', (tools, red, want) => {
    expect(sarifComplete(tools, ALL, red)).toBe(want)
  })
})

describe('parseSarifText', () => {
  it('returns the document for JSON and null for anything else', () => {
    expect(parseSarifText('{"version":"2.1.0","runs":[]}')).toEqual({ version: '2.1.0', runs: [] })
    expect(parseSarifText('zizmor: error: x')).toBeNull()
    expect(parseSarifText('')).toBeNull()
  })
})
