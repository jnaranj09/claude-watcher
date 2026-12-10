// RPMS metrics (bootstrap T20): a gate stopped by Ctrl-C (SIGINT) or SIGTERM is red. Bash runs the
// EXIT trap with `$?` = 0 when a signal stops it, so without INT and TERM traps the gate's trap would
// hand status 0 to `metrics_on_exit` and an interrupted `--all` run would be recorded as a pass
// (found by a real Ctrl-C, 2026-12-10). The gate's own trap lines are run here, as in A2.
import { describe, it, expect } from 'vitest'
import { spawn } from 'node:child_process'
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

const ROOT = resolve(__dirname, '../..')
const gate = readFileSync(join(ROOT, 'tools/gate/ci-local.sh'), 'utf8')
  .split('\n')
  .map((l) => l.trim())
const trapLines = gate.filter((l) => /^trap '.*' (EXIT|INT|TERM)$/.test(l))

async function interrupted(
  signal: 'SIGINT' | 'SIGTERM'
): Promise<{ code: number | null; gateExit: string; red: boolean }> {
  const home = mkdtempSync(join(tmpdir(), 'metrics-signal-home-'))
  const cwd = mkdtempSync(join(tmpdir(), 'metrics-signal-cwd-'))
  try {
    const dir = join(home, '.claude/skills/metrics')
    mkdirSync(dir, { recursive: true })
    const stub = join(dir, 'metrics.py')
    // The stub records the --gate-exit value the trap hands to the collector.
    writeFileSync(
      stub,
      `import sys\nopen(${JSON.stringify(join(cwd, 'gate-exit'))}, 'w').write(sys.argv[sys.argv.index('--gate-exit') + 1])\n`
    )
    chmodSync(stub, 0o755)
    const script = [
      'set -euo pipefail',
      `. '${join(ROOT, 'tools/gate/metrics.sh')}'`,
      "base_allow=''",
      "current='long step'",
      ...trapLines,
      'metrics_start',
      'echo started',
      // Short sleeps: a signal that lands just before a long `sleep` starts would wait for it to end.
      'while :; do sleep 0.1; done'
    ].join('\n')
    const child = spawn('bash', ['-c', script], {
      cwd,
      env: { PATH: process.env.PATH, HOME: home, METRICS_ALL: '1' },
      detached: true
    })
    let err = ''
    child.stderr.on('data', (b: Buffer) => (err += b.toString()))
    await new Promise<void>((ok) => child.stdout.once('data', () => ok()))
    process.kill(-(child.pid ?? 0), signal)
    const code = await new Promise<number | null>((ok) => child.once('close', (c) => ok(c)))
    const f = join(cwd, 'gate-exit')
    return {
      code,
      gateExit: existsSync(f) ? readFileSync(f, 'utf8') : 'none',
      red: err.includes('RED at: long step')
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  }
}

describe('a signal makes the gate red and is recorded as red', () => {
  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143]
  ] as const)(
    '%s → exit %i, collector gets it, RED at printed',
    async (signal, want) => {
      expect(await interrupted(signal)).toEqual({ code: want, gateExit: String(want), red: true })
    },
    20_000
  )
})

// A Ctrl-C while the EXIT trap is collecting must not change the gate's status or skip the cleanup
// (M10): the EXIT trap ignores INT and TERM (final review, 2026-12-10).
describe('a signal during the collect changes nothing', () => {
  it('a green run stays exit 0 and the run folder is removed', async () => {
    const home = mkdtempSync(join(tmpdir(), 'metrics-signal-home-'))
    const cwd = mkdtempSync(join(tmpdir(), 'metrics-signal-cwd-'))
    try {
      const dir = join(home, '.claude/skills/metrics')
      mkdirSync(dir, { recursive: true })
      // The stub says it started, then works for 2 s (a collect in progress).
      writeFileSync(
        join(dir, 'metrics.py'),
        'import sys, time\nprint("collecting", flush=True)\ntime.sleep(2)\n'
      )
      const script = [
        'set -euo pipefail',
        `. '${join(ROOT, 'tools/gate/metrics.sh')}'`,
        "base_allow=''",
        "current='done'",
        ...trapLines,
        'metrics_start',
        'exit 0'
      ].join('\n')
      const child = spawn('bash', ['-c', script], {
        cwd,
        env: { PATH: process.env.PATH, HOME: home, METRICS_ALL: '1' },
        detached: true
      })
      await new Promise<void>((ok) => child.stdout.once('data', () => ok()))
      process.kill(-(child.pid ?? 0), 'SIGINT')
      const code = await new Promise<number | null>((ok) => child.once('close', (c) => ok(c)))
      expect({
        code,
        folder: existsSync(join(cwd, '.metrics')) && readdirSync(join(cwd, '.metrics')).length > 0
      }).toEqual({
        code: 0,
        folder: false
      })
    } finally {
      rmSync(home, { recursive: true, force: true })
      rmSync(cwd, { recursive: true, force: true })
    }
  }, 20_000)
})
