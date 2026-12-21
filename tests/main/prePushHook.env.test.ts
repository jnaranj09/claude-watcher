// The `pre-push` hook clears every GIT_* variable before it runs the gate. Git can export GIT_DIR,
// GIT_INDEX_FILE and more to a hook (it did on a push from a worktree); the gate's tests that build
// throwaway repos then wrote into the real repo (2026-12-21: core.bare = true, user = test,
// fixture commits on the pushed branch). This runs the real hook with a fake `npm` on PATH.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ROOT } from './gateScript'

const HOOK = resolve(ROOT, '.githooks/pre-push')
const SHA = 'a'.repeat(40)
const ZERO = '0'.repeat(40)

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pre-push-env-'))
  // The fake npm writes its arguments, then its environment, so the test sees what the gate got.
  writeFileSync(join(dir, 'npm'), `#!/bin/sh\necho "$*" > "${dir}/args"\nenv > "${dir}/env"\n`)
  chmodSync(join(dir, 'npm'), 0o755)
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const runHook = (refLine: string): number | null =>
  spawnSync('bash', [HOOK], {
    input: `${refLine}\n`,
    env: {
      PATH: `${dir}:${process.env['PATH'] ?? ''}`,
      HOME: dir,
      GIT_DIR: '/somewhere/.git/worktrees/x',
      GIT_INDEX_FILE: '/somewhere/.git/worktrees/x/index',
      GIT_WORK_TREE: '/somewhere',
      GIT_PREFIX: '',
      NOT_GIT: 'kept',
    },
  }).status

describe('pre-push hook environment', () => {
  it('runs the whole gate with no GIT_* variable left, and keeps the others', () => {
    expect(runHook(`refs/heads/b ${SHA} refs/heads/b ${ZERO}`)).toBe(0)
    expect(readFileSync(join(dir, 'args'), 'utf8').trim()).toBe('run -s gate:ci -- --all')
    const env = readFileSync(join(dir, 'env'), 'utf8').split('\n')
    expect(env.filter((line) => line.startsWith('GIT_'))).toEqual([])
    expect(env).toContain('NOT_GIT=kept')
  })

  it('a push that only deletes a branch runs no gate', () => {
    expect(runHook(`(delete) ${ZERO} refs/heads/b ${SHA}`)).toBe(0)
    expect(existsSync(join(dir, 'args'))).toBe(false)
  })
})
