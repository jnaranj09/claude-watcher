// Invariants A3 (crap part) and A9 of the RPMS metrics adoption (spec 2026-12-10): crap.mjs writes
// crap.json = {value: functions over --limit (pinned ones included), total: functions scored} only
// when METRICS_DIR is set, and its exit code and output stay the same either way.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../../tools/crap/crap.mjs'

let dir = ''
let cov = ''
let risky = ''
let allow = ''

const write = (name: string, value: unknown): string => {
  const p = join(dir, name)
  writeFileSync(p, typeof value === 'string' ? value : JSON.stringify(value))
  return p
}

/** One run; `out` is the dir crap.json would land in. */
function run(args: string[], env: NodeJS.ProcessEnv): { code: number; lines: string[] } {
  const lines: string[] = []
  const code = main(
    args,
    { out: (s: string) => lines.push(s), err: (s: string) => lines.push(s) },
    env
  )
  return { code, lines }
}

const outDir = (): string => mkdtempSync(join(dir, 'out-'))

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'crap-metrics-'))
  cov = write('cov.lcov', 'SF:a/x.py\nDA:1,1\nDA:2,0\nDA:3,0\nDA:4,0\nend_of_record\n')
  risky = write('risky.json', [{ file: 'a/x.py', name: 'f', start: 1, end: 4, cc: 8 }]) // CRAP 35
  allow = write('allow.json', [{ file: 'a/x.py', name: 'f', crap: 35, reason: 'pinned' }])
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('A9 crap.json counts offenders, pinned ones included', () => {
  it.each([
    ['a new offender', (): string[] => ['--functions', risky, '--coverage', cov, '--limit', '20']],
    [
      'a pinned offender',
      (): string[] => ['--functions', risky, '--coverage', cov, '--limit', '20', '--allow', allow]
    ]
  ])('%s → {value: 1, total: 1}', (_label, args) => {
    const d = outDir()
    run(args(), { METRICS_DIR: d })
    expect(JSON.parse(readFileSync(join(d, 'crap.json'), 'utf8'))).toEqual({ value: 1, total: 1 })
  })

  it('a function under the limit counts in total only', () => {
    const d = outDir()
    run(['--functions', risky, '--coverage', cov, '--limit', '40'], { METRICS_DIR: d })
    expect(JSON.parse(readFileSync(join(d, 'crap.json'), 'utf8'))).toEqual({ value: 0, total: 1 })
  })

  it('--init-allow writes no crap.json', () => {
    const d = outDir()
    run(['--functions', risky, '--coverage', cov, '--limit', '20', '--init-allow'], {
      METRICS_DIR: d
    })
    expect(readdirSync(d)).toEqual([])
  })

  it('bad input writes no crap.json', () => {
    const d = outDir()
    const r = run(['--functions', risky, '--coverage', write('bad.txt', 'nope')], {
      METRICS_DIR: d
    })
    expect(r.code).toBe(2)
    expect(readdirSync(d)).toEqual([])
  })
})

describe('A3 no METRICS_DIR, no write; same exit code and output either way', () => {
  it('writes nothing without METRICS_DIR', () => {
    const d = outDir()
    run(['--functions', risky, '--coverage', cov, '--limit', '20'], { PWD: d })
    expect(readdirSync(d)).toEqual([])
  })

  it.each([
    ['--limit', '20'],
    ['--limit', '40'],
    ['--limit', '20', '--allow', 'ALLOW']
  ])('args %j: same code and lines with and without METRICS_DIR', (...extra) => {
    const args = [
      '--functions',
      risky,
      '--coverage',
      cov,
      ...extra.map((a) => (a === 'ALLOW' ? allow : a))
    ]
    const plain = run(args, {})
    const withDir = run(args, { METRICS_DIR: outDir() })
    expect(withDir).toEqual(plain)
  })
})
