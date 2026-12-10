// RPMS metric `suppressions.count` (bootstrap T20): the gate's `metrics sums` step adds the two parts
// the suppression guards write (eslint, stylelint) into `$METRICS_DIR/suppressions.json`. Both parts
// must be valid, or no file is written: half a count would read as an improvement. Never fails the
// gate (always exit 0).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PARTS = ['suppressions-eslint.json', 'suppressions-stylelint.json']
const OUT = 'suppressions.json'

/** A part's value, or null unless the file is exactly `{"value": <integer >= 0>}`. */
function partValue(path) {
  if (!existsSync(path)) return null
  let doc
  try {
    doc = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null // not JSON: treated as missing, so no sum is written
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return null
  if (Object.keys(doc).length !== 1 || !Number.isInteger(doc.value) || doc.value < 0) return null
  return doc.value
}

/** The sum of both parts, or null when either is missing or not a count. */
export function sumParts(dir) {
  const values = PARTS.map((p) => partValue(join(dir, p)))
  return values.some((v) => v === null) ? null : values.reduce((a, b) => a + b, 0)
}

/** Writes suppressions.json from the parts, or removes an old one; true when written. Never throws. */
export function writeSum(env = process.env) {
  const dir = env.METRICS_DIR
  if (dir === undefined || dir === '') return false
  try {
    const sum = sumParts(dir)
    if (sum === null) {
      rmSync(join(dir, OUT), { force: true })
      return false
    }
    writeFileSync(join(dir, OUT), JSON.stringify({ value: sum }))
    return true
  } catch {
    return false // a metrics write must never fail the gate; the metric shows no data instead
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeSum()
  process.exitCode = 0
}
