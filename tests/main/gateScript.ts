// Readers for the two files that define the gate: CI's `gate` job (.github/workflows/ci.yml) and
// the local gate script it calls (tools/gate/ci-local.sh, `npm run gate:ci`). Shared by guard
// `crap-budget` (what the gate runs) and guard `ci-parity` (CI runs only the local script).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const ROOT = resolve(__dirname, '../..')
export const CI_YML = readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8')
export const GATE_SCRIPT = readFileSync(resolve(ROOT, 'tools/gate/ci-local.sh'), 'utf8')

/** The gate job's text: from `  gate:` up to the next job. */
export function gateJob(yml: string): string {
  const start = yml.indexOf('\n  gate:')
  if (start < 0) return ''
  const next = yml.slice(start + 1).search(/\n {2}[a-z][\w-]*:\n/)
  return next < 0 ? yml.slice(start) : yml.slice(start, start + 1 + next)
}

/** Each shell line a job runs, trimmed: `- run: x` and the lines of a `run: |` block. */
export function runLines(job: string): string[] {
  const out: string[] = []
  let block = false
  for (const raw of job.split('\n')) {
    const single = /^\s+(?:- )?run: (?!\|)(.+)$/.exec(raw)
    if (/^\s+(?:- )?run: \|\s*$/.test(raw)) block = true
    else if (single?.[1]) {
      block = false
      out.push(single[1].trim())
    } else if (block && /^ {10}\S/.test(raw)) out.push(raw.trim())
    else if (!/^\s*$/.test(raw)) block = false
  }
  return out
}

/** The script's command lines, trimmed: no blank lines, no `#` comment lines. */
export function scriptLines(script: string): string[] {
  return script
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
}
