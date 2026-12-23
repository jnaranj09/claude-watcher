// The design source behind the UI guards (design-tokens, design-parity): the committed snapshot of
// design/desktop-ui.fig (tools/design/snapshot.mjs) and the name map. Fails closed: a shape it does
// not know throws, so the guards turn red instead of passing on nothing.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'

export const ROOT = resolve(__dirname, '../..')
const FIG = resolve(ROOT, 'design/desktop-ui.fig')
const SNAPSHOT = resolve(ROOT, 'design/desktop-ui.json')
const MAP = resolve(ROOT, 'design/design-map.json')

const SnapshotSchema = z.strictObject({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  tokens: z.record(z.string(), z.union([z.string(), z.number()])),
  components: z.array(z.string().min(1))
})
const DesignMapSchema = z.strictObject({
  /** Design token → CSS custom property, only where the name is not `--<token>`. */
  tokens: z.record(z.string(), z.string().startsWith('--')),
  /** Design component → its file under the components folder (no extension) and its variant, only
   *  where the default mapping (`X/Y` → `X/X`, variant `y`) is wrong. */
  components: z.record(
    z.string(),
    z.strictObject({ component: z.string().min(1), variant: z.string().optional() })
  )
})
export type Design = z.infer<typeof SnapshotSchema>
export type DesignMap = z.infer<typeof DesignMapSchema>

/** The snapshot, or a throw when `fig` is not the file it was made from. */
export function parseDesign(json: unknown, fig: Buffer): Design {
  const design = SnapshotSchema.parse(json)
  if (createHash('sha256').update(fig).digest('hex') !== design.sha256)
    throw new Error('design/desktop-ui.fig changed: run `npm run design:snapshot`')
  return design
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))
export const readDesign = (): Design => parseDesign(readJson(SNAPSHOT), readFileSync(FIG))
export const readDesignMap = (): DesignMap => DesignMapSchema.parse(readJson(MAP))
