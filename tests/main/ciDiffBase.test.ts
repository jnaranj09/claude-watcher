// Pins tools/ci/diff_base.py, the diff base the changed-code CI gates (`flow-docs`, `mutation-run`,
// `mutation-gate` in .github/workflows/ci.yml) read from the event file. A wrong base on a push to
// main makes the gates diff the wrong range: silently nothing (a green that checked no file), or
// the whole history. Each case runs the script in a temp repo with a fake event file.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../..')
const SCRIPT = path.join(ROOT, 'tools/ci/diff_base.py')
const ZERO = '0'.repeat(40)

let repo = ''
let first = ''
let second = ''

const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd: repo,
    encoding: 'utf8',
  }).trim()

function run(
  mode: string,
  eventName: string,
  event: unknown,
  baseRef = '',
): { status: number | null; stdout: string; stderr: string } {
  const eventPath = path.join(repo, '.git', 'test-event.json')
  writeFileSync(eventPath, JSON.stringify(event))
  const r = spawnSync('python3', [SCRIPT, mode], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_EVENT_PATH: eventPath, GITHUB_EVENT_NAME: eventName, GITHUB_BASE_REF: baseRef },
  })
  return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr }
}

beforeAll(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'ci-diff-base-'))
  git('init', '-q')
  writeFileSync(path.join(repo, 'a.txt'), '1\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'one')
  first = git('rev-parse', 'HEAD')
  writeFileSync(path.join(repo, 'a.txt'), '2\n')
  git('commit', '-q', '-am', 'two')
  second = git('rev-parse', 'HEAD')
  writeFileSync(path.join(repo, 'a.txt'), '3\n')
  git('commit', '-q', '-am', 'three')
})

afterAll(() => {
  rmSync(repo, { recursive: true, force: true })
})

describe('tools/ci/diff_base.py', () => {
  it('pull_request: base is the PR base SHA, config-ref the target branch', () => {
    const event = { pull_request: { base: { sha: first } } }
    expect(run('base', 'pull_request', event, 'main')).toMatchObject({ status: 0, stdout: first })
    expect(run('config-ref', 'pull_request', event, 'main')).toMatchObject({ status: 0, stdout: 'origin/main' })
  })

  it('push: base and config-ref are the `before` SHA (the tip before this push)', () => {
    const event = { before: first }
    expect(run('base', 'push', event)).toMatchObject({ status: 0, stdout: first })
    expect(run('config-ref', 'push', event)).toMatchObject({ status: 0, stdout: first })
  })

  it('push of a new branch (`before` all zeros) falls back to HEAD~1 and says so', () => {
    const r = run('base', 'push', { before: ZERO })
    expect(r).toMatchObject({ status: 0, stdout: second })
    expect(r.stderr).toContain('first push')
    expect(run('config-ref', 'push', { before: ZERO })).toMatchObject({ status: 0, stdout: second })
  })

  it('force push (`before` not in history) falls back to HEAD~1 and says so', () => {
    const gone = 'f'.repeat(40)
    const r = run('base', 'push', { before: gone })
    expect(r).toMatchObject({ status: 0, stdout: second })
    expect(r.stderr).toContain('force push')
  })

  it('exits 2 on another event, a PR event without its base, or a bad mode', () => {
    expect(run('base', 'workflow_dispatch', {}).status).toBe(2)
    expect(run('base', 'pull_request', {}, 'main').status).toBe(2)
    expect(run('nope', 'push', { before: first }).status).toBe(2)
  })

  it('ci.yml reads the base from this script in every changed-code gate job', () => {
    const yml = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8')
    const jobs = yml.split(/\n(?= {2}[a-z][\w-]*:\n)/)
    for (const job of ['flow-docs', 'mutation-run', 'mutation-gate']) {
      const body = jobs.find((chunk) => chunk.startsWith(`  ${job}:\n`))
      expect(body, job).toContain('python3 tools/ci/diff_base.py base')
    }
  })
})
