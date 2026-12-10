// Invariant A8 of the RPMS metrics adoption (spec 2026-12-10): `metrics sums` writes
// suppressions.json only from two valid parts, never half a count, and never fails the gate.
import { describe, it, expect, afterEach } from 'vitest'
import fc from 'fast-check'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { sumParts, writeSum } from '../../tools/gate/metrics-sum.mjs'

const SCRIPT = resolve(__dirname, '../../tools/gate/metrics-sum.mjs')
const PARTS = ['suppressions-eslint.json', 'suppressions-stylelint.json']
const dirs: string[] = []
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'metrics-sum-'))
  dirs.push(d)
  return d
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** A part: missing, a valid count, or one of the bad shapes. */
const part = fc.oneof(
  fc.constant<string | null>(null),
  fc.nat({ max: 5000 }).map((n) => JSON.stringify({ value: n })),
  fc.constantFrom(
    '{"value": -1}',
    '{"value": 1.5}',
    '"x"',
    '{}',
    '{"value": 1, "extra": 2}',
    'not json'
  )
)
const valueOf = (text: string | null): number | null => {
  if (text === null) return null
  const m = /^\{"value":(\d+)\}$/.exec(text)
  return m?.[1] === undefined ? null : Number(m[1])
}

function setup(parts: (string | null)[]): string {
  const d = tempDir()
  parts.forEach((t, i) => {
    if (t !== null) writeFileSync(join(d, PARTS[i] ?? ''), t)
  })
  writeFileSync(join(d, 'suppressions.json'), '{"value": 999999}') // an old one must not survive
  return d
}

describe('A8 metrics sums', () => {
  it('sums two valid parts, else writes no suppressions.json', () => {
    fc.assert(
      fc.property(part, part, (a, b) => {
        const d = setup([a, b])
        const [va, vb] = [valueOf(a), valueOf(b)]
        const want = va !== null && vb !== null ? va + vb : null
        expect(sumParts(d)).toBe(want)
        expect(writeSum({ METRICS_DIR: d })).toBe(want !== null)
        const out = join(d, 'suppressions.json')
        const written: unknown = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null
        expect(written).toEqual(want === null ? null : { value: want })
      }),
      { numRuns: 200 }
    )
  })

  it("adds today's pins to 1575", () => {
    const d = setup(['{"value": 1396}', '{"value": 179}'])
    expect(writeSum({ METRICS_DIR: d })).toBe(true)
    expect(JSON.parse(readFileSync(join(d, 'suppressions.json'), 'utf8'))).toEqual({ value: 1575 })
  })

  it('exits 0 as a script, with or without parts and METRICS_DIR', () => {
    for (const env of [
      { METRICS_DIR: setup([null, null]) },
      { METRICS_DIR: setup(['"x"', null]) },
      {}
    ]) {
      const r = spawnSync(process.execPath, [SCRIPT], { env: { PATH: process.env.PATH, ...env } })
      expect(r.status).toBe(0)
    }
  })
})
