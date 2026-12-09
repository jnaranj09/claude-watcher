// Guard `crap-budget` (.claude/rules/testing.md "Risky code"). The gate (tools/gate/ci-local.sh,
// `npm run gate:ci`, which CI's `gate` job and the `pre-push` hook both run) writes the coverage
// report, then scores every function with `npm run crap` (tools/crap/crap.mjs): CRAP limit 30, the
// pinned allow list crap-allow.json, and `--base-allow` (the list as it is on main), so the list
// only shrinks. This fails when the gate drops the step, the limit, the allow list or the base copy,
// or when the mods (src/mod, tested by `claude plugin test`, not Vitest) are scored without
// coverage.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import config from '../../vitest.config'
import { GATE_SCRIPT, ROOT, runLines, scriptLines } from './gateScript'

const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
}

const lines = scriptLines(GATE_SCRIPT)
const crapScript = pkg.scripts.crap ?? ''
const [ccPart = '', crapPart = ''] = crapScript.split(' && ')
const BASE_COPY = 'git show origin/main:crap-allow.json >"$base_allow"'
const FETCH = 'git fetch --no-tags --depth=1 origin +refs/heads/main:refs/remotes/origin/main'
const SCORE = 'npm run -s crap -- --base-allow "$base_allow"'

describe('runLines (probes)', () => {
  it('reads single runs and the lines of a run block, and stops at the next key', () => {
    const job = [
      '  gate:',
      '    steps:',
      '      - run: npm ci',
      '      - name: x',
      '        run: |',
      '          a b',
      '          c',
      '      - run: d',
      '        env:',
      '          K: v'
    ].join('\n')
    expect(runLines(job)).toEqual(['npm ci', 'a b', 'c', 'd'])
  })
})

describe('the gate: the CRAP budget', () => {
  it('reads the gate script (a scan that read nothing proves nothing)', () => {
    expect(lines).toContain('npm run -s typecheck')
  })

  it('writes the coverage report, then extracts and scores every function, in that order', () => {
    const order = [lines.indexOf('npm run -s test:coverage'), lines.indexOf(SCORE)]
    expect(Math.min(...order)).toBeGreaterThanOrEqual(0)
    expect(order).toEqual([...order].sort((x, y) => x - y))
    expect(ccPart).toMatch(/^node tools\/crap\/cc_ts\.mjs .*> coverage\/functions\.json$/)
    expect(crapPart).toMatch(/^node tools\/crap\/crap\.mjs --functions coverage\/functions\.json /)
  })

  it('scores with CRAP limit 30 against the pinned allow list', () => {
    expect(crapPart).toMatch(/--limit 30(\s|$)/)
    expect(crapPart).toMatch(/--allow crap-allow\.json(\s|$)/)
  })

  // An empty base on the first change failed every pin as new (PR #4's first CI run).
  it('compares the allow list with main’s copy, the branch’s own when main has none', () => {
    const copy = lines.indexOf(BASE_COPY)
    expect(copy).toBeGreaterThanOrEqual(0)
    expect(copy).toBeLessThan(lines.indexOf(SCORE))
    // Only a main with no list falls back to the branch's own; any other read failure is red.
    expect(lines[copy - 1]).toBe('if git cat-file -e origin/main:crap-allow.json 2>/dev/null; then')
    // The shallow CI clone fetches main into `origin/main` first, or it does not exist there.
    expect(lines.indexOf(FETCH)).toBeGreaterThanOrEqual(0)
    expect(lines.indexOf(FETCH)).toBeLessThan(copy)
  })

  it('leaves the mods out of the score and out of the coverage run', () => {
    expect(crapPart).toMatch(/--exclude src\/mod\/(\s|$)/)
    expect(config.test?.coverage?.exclude).toContain('src/mod/**')
  })
})
