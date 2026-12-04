// Guard `invariant-lock`, layer 2 of the invariant lock (layer 1 is the PreToolUse hook
// `.claude/hooks/invariant-lock.sh`, which blocks the agent). The owner approves invariant tests and
// commits them with `docs/agent/invariants.lock`, one line per file: `<sha256 hex>  <path>`. This
// guard fails when a listed file's bytes no longer match, a listed file is gone, a line is
// malformed or points outside the repo, or the manifest lists nothing. No manifest = no lock = green.
// Changing an invariant is the owner's act: edit the test and the manifest, then commit.
// Known gap: it compares against the WORKING-TREE manifest, so a test and its manifest line changed
// together stay green; a manifest diff is a review item.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')
const MANIFEST = 'docs/agent/invariants.lock'
const HOOK = resolve(ROOT, '.claude/hooks/invariant-lock.sh')
// The same string as the hook's `LINE` (a test below reads the hook and compares).
const LINE = /^([0-9a-f]{64}) {2}(\S.*)$/
const LINE_SOURCE = String.raw`^([0-9a-f]{64})  (\S.*)$`

const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')

function checkLine(root: string, raw: string, n: number): string | null {
  const m = LINE.exec(raw)
  if (m?.[1] === undefined || m[2] === undefined) {
    return `${MANIFEST}:${n}: malformed line (want \`<64 hex>  <path>\`): ${JSON.stringify(raw)}`
  }
  const [want, rel] = [m[1], m[2]]
  const target = resolve(root, rel)
  const back = relative(root, target)
  if (isAbsolute(rel) || back.startsWith('..') || isAbsolute(back)) {
    return `${MANIFEST}:${n}: path leaves the repo: ${rel}`
  }
  if (!existsSync(target)) return `${rel}: listed in ${MANIFEST} but missing`
  if (sha256(readFileSync(target)) !== want) {
    return `${rel}: content differs from ${MANIFEST} (locked invariant test was changed)`
  }
  return null
}

/** Every finding for the repo at `root`; [] when green (including: no manifest at all). */
function checkInvariantLock(root: string): string[] {
  const file = join(root, MANIFEST)
  if (!existsSync(file)) return []
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .map((raw, i) => ({ raw, n: i + 1 }))
    .filter(({ raw }) => raw.trim() !== '')
  const findings = lines.flatMap(({ raw, n }) => checkLine(root, raw, n) ?? [])
  if (lines.length === 0)
    findings.push(`${MANIFEST} exists but lists no file (an empty lock protects nothing)`)
  return findings
}

const TEST_REL = 'tests/inv/total.test.ts'
const TEST_TEXT = "it('adds', () => expect(1 + 1).toBe(2))\n"

describe('checkInvariantLock (probes)', () => {
  const temps: string[] = []
  afterEach(() => {
    for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true })
  })

  /** A temp repo with one locked test file and a manifest that matches it. */
  function lockedRepo(): string {
    const root = mkdtempSync(join(tmpdir(), 'invariant-lock-'))
    temps.push(root)
    mkdirSync(dirname(join(root, TEST_REL)), { recursive: true })
    writeFileSync(join(root, TEST_REL), TEST_TEXT)
    mkdirSync(dirname(join(root, MANIFEST)), { recursive: true })
    writeFileSync(join(root, MANIFEST), `${sha256(TEST_TEXT)}  ${TEST_REL}\n`)
    return root
  }

  it('is green when every listed file matches its hash', () => {
    expect(checkInvariantLock(lockedRepo())).toEqual([])
  })

  it('is green when the repo has no manifest (no lock)', () => {
    const root = lockedRepo()
    rmSync(join(root, MANIFEST))
    expect(checkInvariantLock(root)).toEqual([])
  })

  it.each([
    [
      'one byte of a listed file changed',
      TEST_REL,
      (r: string) => writeFileSync(join(r, TEST_REL), `${TEST_TEXT} `)
    ],
    ['a listed file deleted', 'missing', (r: string) => rmSync(join(r, TEST_REL))],
    ['the manifest emptied', 'lists no file', (r: string) => writeFileSync(join(r, MANIFEST), '')],
    [
      'a line with a short hash',
      'malformed',
      (r: string) => writeFileSync(join(r, MANIFEST), `abc123  ${TEST_REL}\n`)
    ],
    [
      'a path that leaves the repo',
      'leaves the repo',
      (r: string) => writeFileSync(join(r, MANIFEST), `${'a'.repeat(64)}  ../x.ts\n`)
    ]
  ])('fails when %s', (_label, finding, breakIt) => {
    const root = lockedRepo()
    breakIt(root)
    expect(checkInvariantLock(root).join('\n')).toContain(finding)
  })
})

describe('invariant lock in this repo', () => {
  it('every test the manifest lists still matches its approved bytes', () => {
    expect(checkInvariantLock(ROOT)).toEqual([])
  })

  it("the hook reads manifest lines with the same pattern as this guard (the hook's LINE)", () => {
    expect(LINE.source.replace(' {2}', '  ')).toBe(LINE_SOURCE)
    expect(readFileSync(HOOK, 'utf8')).toContain(`LINE = re.compile(r"${LINE_SOURCE}")`)
  })
})
