// Guard `ci-parity`: CI's `gate` job runs the local gate (`npm run gate:ci`,
// tools/gate/ci-local.sh) and no check of its own, and the `pre-push` hook runs the same script. A
// check written straight into the job would run in CI only, so a push would be the first place it
// turns red (PR #14: the CRAP budget, which a local `npm test` never runs).
import { describe, it, expect } from 'vitest'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { CI_YML, GATE_SCRIPT, ROOT, gateJob, runLines, scriptLines } from './gateScript'

const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
}
const HOOK = resolve(ROOT, '.githooks/pre-push')

describe('ci-parity: CI and the machine run one gate', () => {
  // `runLines` reads `run:` and `run: |` steps; a `run: >-` step or a `uses:` action is not a
  // shell check this job may grow, and would need reading here too.
  it("CI's gate job installs, then runs `npm run gate:ci` and nothing else", () => {
    expect(runLines(gateJob(CI_YML))).toEqual(['npm ci', 'npm run gate:ci'])
  })

  it("CI's shallow clone skips only the flow docs, which CI's own flow-docs job checks", () => {
    expect(gateJob(CI_YML)).toMatch(
      /run: npm run gate:ci\n {8}env:\n {10}GATE_CI_SKIP_FLOWS: '1'\n/
    )
  })

  it('the gate runs every step of the old CI job, in order', () => {
    const lines = scriptLines(GATE_SCRIPT)
    const order = [
      'npm run -s typecheck',
      'npm run -s lint',
      'npm run -s test:coverage',
      'npm run -s crap -- --base-allow "$base_allow"',
      'python3 tools/flows/check_flows.py --base "$base" --baseline-base origin/main',
      'npm run -s build'
    ].map((l) => lines.indexOf(l))
    expect(Math.min(...order)).toBeGreaterThanOrEqual(0)
    expect(order).toEqual([...order].sort((x, y) => x - y))
  })

  it('`npm run gate:ci` is the local gate script', () => {
    expect(pkg.scripts['gate:ci']).toBe('bash tools/gate/ci-local.sh')
  })

  it('the pre-push hook runs the whole gate, and npm install turns the hook folder on', () => {
    expect(readFileSync(HOOK, 'utf8')).toMatch(/^exec npm run -s gate:ci -- --all$/m)
    // Git runs a hook only when it is executable.
    expect(statSync(HOOK).mode & 0o111).not.toBe(0)
    expect(pkg.scripts.prepare).toMatch(/^git config core\.hooksPath \.githooks /)
  })
})
