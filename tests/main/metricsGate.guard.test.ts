// Invariants A1, A2, A4 and A6 of the RPMS metrics adoption (spec 2026-12-10, bootstrap T20 pilot).
// A1: the gate's wiring (one EXIT trap that ends with the metrics hook, the hook sourced before it,
//     the steps around the pinned lines). A2: the trap keeps the gate's exit status whatever the
//     collector does. A4: the three guards write exactly their real totals under METRICS_DIR.
// A6: the guards change only by an import and one write call after their last expect (owner,
//     2026-12-10: "make sure test functionality stay untouched").
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { threatCount } from '../support/threatCount'

const ROOT = resolve(__dirname, '../..')
const GATE = join(ROOT, 'tools/gate/ci-local.sh')
const SNIPPET = join(ROOT, 'tools/gate/metrics.sh')
const GUARDS = [
  'tests/main/eslintSuppressions.guard.test.ts',
  'tests/main/stylelintSuppressions.guard.test.ts',
  'tests/main/threatModel.guard.test.ts'
]

const gateLines = (): string[] =>
  readFileSync(GATE, 'utf8')
    .split('\n')
    .map((l) => l.trim())
const indexOf = (lines: string[], test: (l: string) => boolean): number => lines.findIndex(test)

describe('A1 ci-local.sh metrics wiring', () => {
  it('has one EXIT trap, sourced snippet before it, status saved first and the hook last', () => {
    const lines = gateLines()
    const traps = lines.filter((l) => /^trap '.*' EXIT$/.test(l))
    expect(traps).toHaveLength(1)
    const trap = traps[0] ?? ''
    const source = lines.indexOf('. tools/gate/metrics.sh')
    expect(source).toBeGreaterThanOrEqual(0)
    expect(source).toBeLessThan(lines.indexOf(trap))
    const body = trap.slice("trap '".length, -"' EXIT".length)
    expect(body.startsWith('status=$?;')).toBe(true)
    expect(body).toContain('rm -f "$base_allow"')
    expect(body).toContain('RED at:')
    expect(body.endsWith('metrics_on_exit "$status"; exit "$status"')).toBe(true)
  })

  it('places the metrics steps around the pinned gate lines', () => {
    const lines = gateLines()
    const crap = lines.indexOf('npm run -s crap -- --base-allow "$base_allow"')
    expect(crap).toBeGreaterThan(0)
    expect(lines[crap - 1]).toBe('rm -f "$METRICS_DIR/crap.json"')
    const tests = lines.indexOf('npm run -s test:coverage')
    const sum = lines.indexOf('node tools/gate/metrics-sum.mjs')
    expect(sum).toBeGreaterThan(tests)
    expect(sum).toBeLessThan(crap)
    const check = indexOf(lines, (l) => l === 'metrics_check')
    expect(check).toBeGreaterThanOrEqual(0)
    expect(check).toBeLessThan(lines.indexOf('npm run -s build'))
  })
})

/** A copy of the gate's trap in a throwaway shell: snippet sourced, trap set, then `exit <status>`. */
function runTrap(
  status: number,
  stub: 'fail' | 'absent' | 'hang'
): { code: number | null; left: string[] } {
  const home = mkdtempSync(join(tmpdir(), 'metrics-a2-home-'))
  const cwd = mkdtempSync(join(tmpdir(), 'metrics-a2-cwd-'))
  try {
    if (stub !== 'absent') {
      const dir = join(home, '.claude/skills/metrics')
      mkdirSync(dir, { recursive: true })
      const script = join(dir, 'metrics.py')
      writeFileSync(
        script,
        stub === 'fail' ? 'import sys\nsys.exit(1)\n' : 'import time\ntime.sleep(60)\n'
      )
      chmodSync(script, 0o755)
    }
    const trap = gateLines().find((l) => /^trap '.*' EXIT$/.test(l)) ?? ''
    const script = [
      'set -euo pipefail',
      `. '${SNIPPET}'`,
      "base_allow=''",
      "current='probe'",
      trap,
      'metrics_start',
      `exit ${status}`
    ].join('\n')
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: home, METRICS_ALL: '1' }
    const r = spawnSync('bash', ['-c', script], { cwd, env, encoding: 'utf8', timeout: 40_000 })
    const metrics = join(cwd, '.metrics')
    return { code: r.status, left: existsSync(metrics) ? readdirSync(metrics) : [] }
  } finally {
    rmSync(home, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  }
}

describe('A2 the trap keeps the gate exit status', () => {
  it('exits with the gate status when the collector fails', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), (s) => {
        const r = runTrap(s, 'fail')
        expect(r).toEqual({ code: s, left: [] })
      }),
      { numRuns: 20 }
    )
  }, 60_000)

  it('exits with the gate status when metrics.py is absent', () => {
    expect(runTrap(3, 'absent')).toEqual({ code: 3, left: [] })
  })

  it('exits with the gate status when the collector hangs', () => {
    const start = Date.now()
    expect(runTrap(7, 'hang')).toEqual({ code: 7, left: [] })
    expect(Date.now() - start).toBeLessThan(35_000)
  }, 45_000)
})

const readJson = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'))

// A4 reads the threat table itself: importing the guard test file would register (and run) the
// guard's tests again in this file (owner, 2026-12-10). Same table shape and reference split as the
// guard: the rows under `## Threats`, the fifth cell is "Covered by".
function threatRows(md: string): { covered: string }[] {
  const start = md.indexOf('\n## Threats')
  const rows: { covered: string }[] = []
  for (const line of md
    .slice(start + 1)
    .split('\n')
    .slice(1)) {
    if (line.startsWith('## ')) break
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim())
    if (!line.startsWith('|') || cells.length !== 5 || cells[0] === 'ID') continue
    if (cells.every((c) => /^-+$/.test(c))) continue
    rows.push({ covered: cells[4] ?? '' })
  }
  return rows
}
const splitRefs = (covered: string): string[] =>
  covered
    .split(/;\s+(?=(?:test|file|npm|ci|accepted|out of scope|manual|gap):)/)
    .map((r) => r.trim())
    .filter((r) => r !== '')
const pinOf = (file: string): number => {
  const m = /^const PINNED_TOTAL = (\d+)$/m.exec(readFileSync(join(ROOT, file), 'utf8'))
  if (m?.[1] === undefined) throw new Error(`${file}: no PINNED_TOTAL`)
  return Number(m[1])
}

describe('A4 the guards write exactly their real totals', () => {
  // The vitest run itself also writes its JUnit report (tests-*.xml, vitest.config.ts) there: that
  // file is the config's, not a guard's, so it is left out of the list (owner, 2026-12-10).
  it('writes the two suppression parts and threats.json, and nothing else', () => {
    const dir = mkdtempSync(join(tmpdir(), 'metrics-a4-'))
    try {
      const env = { ...process.env, METRICS_DIR: dir }
      // One worker: a nested full pool competes with the outer run for every core (owner, 2026-12-10).
      const r = spawnSync('npx', ['vitest', 'run', '--maxWorkers=1', ...GUARDS], {
        cwd: ROOT,
        env,
        encoding: 'utf8'
      })
      expect(r.status).toBe(0)
      const written = readdirSync(dir).filter((f) => !/^tests-.*\.xml$/.test(f))
      expect(written.sort()).toEqual([
        'suppressions-eslint.json',
        'suppressions-stylelint.json',
        'threats.json'
      ])
      expect(readJson(join(dir, 'suppressions-eslint.json'))).toEqual({
        value: pinOf(GUARDS[0] ?? '')
      })
      expect(readJson(join(dir, 'suppressions-stylelint.json'))).toEqual({
        value: pinOf(GUARDS[1] ?? '')
      })
      const rows = threatRows(readFileSync(join(ROOT, 'docs/threat-model.md'), 'utf8'))
      expect(rows.length).toBeGreaterThan(0)
      expect(readJson(join(dir, 'threats.json'))).toEqual(threatCount(rows, splitRefs, () => null))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)
})

// A6 reads each guard as it is, not a diff: a diff against main is empty once this lands, and CI's
// clone is shallow. The one-time diff check (no line removed or edited) is part of the review.
describe('A6 the guard tests change only by an import and one write after their last expect', () => {
  it.each(GUARDS)('%s', (file) => {
    const text = readFileSync(join(ROOT, file), 'utf8')
    const lines = text.split('\n')
    const calls = lines.flatMap((l, i) => (/\bwriteMetricsReport\(/.test(l) ? [i] : []))
    expect(calls).toHaveLength(1)
    const at = calls[0] ?? -1
    const lastExpect = lines.reduce((last, l, i) => (l.includes('expect(') ? i : last), -1)
    expect(at).toBeGreaterThan(lastExpect)
    // The call is the last statement of the last `it`: only closing brackets follow it.
    let end = at
    while (end < lines.length && !/\)\s*$/.test(lines[end] ?? '')) end++
    expect(lines.slice(end + 1).every((l) => /^\s*(\}\)\s*)*$/.test(l))).toBe(true)
    expect(text).not.toMatch(/METRICS_DIR|process\.env/)
    const supportImports = lines.filter((l) => l.includes("from '../support/"))
    expect(
      supportImports.every((l) =>
        /^import \{[^}]*\} from '\.\.\/support\/(metricsReport|threatCount)'$/.test(l)
      )
    ).toBe(true)
  })
})
