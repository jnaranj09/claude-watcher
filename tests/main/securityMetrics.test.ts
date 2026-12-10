// Invariants A3 (run.mjs part) and A11 of the RPMS metrics adoption (spec 2026-12-10): the scanner
// SARIF for `sec.open_high` holds what the gate judges (allow-listed results suppressed, gitleaks
// secrets high), is written all or nothing, and nothing is written without METRICS_DIR.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SCANS, toMetricsSarif, writeMetricsSarif } from '../../security/metricsSarif.mjs'

const dirs: string[] = []
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'security-metrics-'))
  dirs.push(d)
  return d
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

interface Result {
  ruleId: string
  level?: string
  suppressions?: unknown[]
  locations: { physicalLocation: { artifactLocation: { uri: string } } }[]
}
interface Sarif {
  version: '2.1.0'
  runs: { tool: { driver: { name: string } }; results: Result[] }[]
}

const result = (ruleId: string, uri: string): Result => ({
  ruleId,
  locations: [{ physicalLocation: { artifactLocation: { uri } } }]
})
const sarif = (tool: string, results: Result[]): Sarif => ({
  version: '2.1.0',
  runs: [{ tool: { driver: { name: tool } }, results }]
})
const results = (doc: unknown): Result[] => (doc as Sarif).runs.flatMap((r) => r.results)

describe('A11 toMetricsSarif', () => {
  it('lists the six scans', () => {
    expect([...SCANS]).toEqual([
      'gitleaks-history',
      'gitleaks-staged',
      'gitleaks-worktree',
      'trivy',
      'semgrep',
      'zizmor'
    ])
  })

  it.each(['gitleaks-history', 'gitleaks-staged', 'gitleaks-worktree'])(
    '%s: every result is level error',
    (scan) => {
      const input = sarif('gitleaks', [
        result('slack-webhook-url', 'a.txt'),
        result('generic-api-key', 'b.txt')
      ])
      const before = JSON.stringify(input)
      const out = results(toMetricsSarif(scan, input, new Set()))
      expect(out.map((r) => r.level)).toEqual(['error', 'error'])
      expect(JSON.stringify(input)).toBe(before)
    }
  )

  it('semgrep: the allowed id (last rule part : path) is suppressed, the other is not', () => {
    const input = sarif('Semgrep OSS', [
      result('security.semgrep.dynamic-code', 'src/a.ts'),
      result('security.semgrep.dynamic-code', 'src/b.ts')
    ])
    const out = results(toMetricsSarif('semgrep', input, new Set(['dynamic-code:src/a.ts'])))
    expect(out.map((r) => (r.suppressions ?? []).length > 0)).toEqual([true, false])
  })

  it('zizmor: the allowed id (rule : path) is suppressed, the other is not', () => {
    const input = sarif('zizmor', [
      result('unpinned-uses', '.github/workflows/ci.yml'),
      result('unpinned-uses', '.github/workflows/release.yml')
    ])
    const out = results(
      toMetricsSarif('zizmor', input, new Set(['unpinned-uses:.github/workflows/ci.yml']))
    )
    expect(out.map((r) => (r.suppressions ?? []).length > 0)).toEqual([true, false])
  })

  it('trivy: results pass through unchanged', () => {
    const input = sarif('Trivy', [result('CVE-2026-1', 'package-lock.json')])
    expect(toMetricsSarif('trivy', input, new Set(['CVE-2026-1']))).toEqual(input)
  })
})

describe('A3 and A11 writeMetricsSarif', () => {
  const all = (): Map<string, unknown> => new Map(SCANS.map((s) => [s, sarif(s, [])]))

  it('writes nothing without METRICS_DIR', () => {
    expect(writeMetricsSarif({}, all(), true)).toEqual([])
    expect(writeMetricsSarif({ METRICS_DIR: '' }, all(), true)).toEqual([])
  })

  it('writes one sec-<scan>.sarif per scan when every scan is green', () => {
    const d = tempDir()
    const names = writeMetricsSarif({ METRICS_DIR: d }, all(), true)
    const want = SCANS.map((s) => `sec-${s}.sarif`).sort()
    expect([...names].sort()).toEqual(want)
    expect(readdirSync(d).sort()).toEqual(want)
  })

  it('leaves no sec-*.sarif when any scan is not green', () => {
    const d = tempDir()
    writeFileSync(join(d, 'sec-trivy.sarif'), '{}')
    writeFileSync(join(d, 'tests-desktop.xml'), '<testsuites/>')
    expect(writeMetricsSarif({ METRICS_DIR: d }, all(), false)).toEqual([])
    expect(readdirSync(d)).toEqual(['tests-desktop.xml'])
  })
})
