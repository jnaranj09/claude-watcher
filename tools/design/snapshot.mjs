// Writes design/desktop-ui.json from design/desktop-ui.fig: every token, every component name and the
// SHA-256 of the .fig. The `.fig` is binary and only the OpenPencil CLI reads it; the CLI is not a
// dependency of this repo (244 MB, open HIGH advisories, 2026-12-23), so the design guards read this
// file instead, and the hash tells them when the .fig changed without a new snapshot.
// Run `npm run design:snapshot` after every change of the design file. Needs `openpencil` on PATH.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..')
const FIG = resolve(ROOT, 'design/desktop-ui.fig')
const OUT = resolve(ROOT, 'design/desktop-ui.json')

// Runs inside `openpencil eval` and only reads. Not `openpencil variables --json` or `find`: in
// 0.18.0 the first drops a colour's alpha and the second stops at 100 nodes of one page.
const READ_FIG = `
const variables = figma.variables.getLocalVariables().map((v) => ({
  name: v.name, type: v.resolvedType, values: Object.values(v.valuesByMode) }))
const components = figma.root.children.flatMap((page) =>
  page.findAll((n) => n.type === 'COMPONENT' || n.type === 'COMPONENT_SET')
    .map((n) => ({ name: n.name, type: n.type })))
return { variables, components }`

/** `{ r, g, b, a }` (0 to 1) as `#rrggbb`, or `#rrggbbaa` when not opaque; null for another shape. */
function figHex(v) {
  if (v === null || typeof v !== 'object') return null
  const channels = [v.r, v.g, v.b, v.a]
  if (!channels.every((c) => typeof c === 'number' && c >= 0 && c <= 1)) return null
  const hex = channels
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
  return `#${hex.endsWith('ff') ? hex.slice(0, 6) : hex}`
}

/** One variable's value as the snapshot holds it; null for a shape this script does not know. */
function plainValue(type, raw) {
  if (type === 'COLOR') return figHex(raw)
  // Numbers are stored as 32-bit floats: 1.3 comes back as 1.2999999523.
  if (type === 'FLOAT' && typeof raw === 'number') return Number(raw.toPrecision(6))
  if (type === 'STRING' && typeof raw === 'string') return raw
  return null
}

/** The snapshot of what READ_FIG returned; throws on any shape it does not know (fail closed). */
export function snapshotOf(raw, sha256) {
  if (!Array.isArray(raw?.variables) || !Array.isArray(raw?.components))
    throw new Error('fig: no variables or components list')
  const tokens = {}
  for (const { name, type, values } of raw.variables) {
    if (Object.hasOwn(tokens, name)) throw new Error(`fig: two variables named ${name}`)
    if (!Array.isArray(values) || values.length !== 1)
      throw new Error(`fig: variable ${name} needs exactly one mode`)
    const value = plainValue(type, values[0])
    if (value === null) throw new Error(`fig: variable ${name} has a value this script cannot read`)
    tokens[name] = value
  }
  const components = raw.components.map(({ name, type }) => {
    if (type !== 'COMPONENT')
      throw new Error(`fig: ${name} is a component set; use plain components (Button/Primary)`)
    return name
  })
  return { sha256, tokens, components: components.sort() }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sha256 = createHash('sha256').update(readFileSync(FIG)).digest('hex')
  const out = execFileSync('openpencil', ['eval', FIG, '--json', '-c', READ_FIG], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
  const snapshot = snapshotOf(JSON.parse(out), sha256)
  writeFileSync(OUT, `${JSON.stringify(snapshot, null, 2)}\n`)
  console.log(
    `design/desktop-ui.json: ${Object.keys(snapshot.tokens).length} tokens, ${snapshot.components.length} components`
  )
}
