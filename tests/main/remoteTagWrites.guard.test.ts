// Invariant I16 of phone tags (spec 2026-12-10 "Invariants"): no phone or API command can create,
// rename, recolour or delete a tag. No non-test file under `src/main/remote/commands` or
// `src/main/api/commands` imports the tags store (`src/main/persistence/tags.ts`), by any import
// form (value, type, re-export, `import('…')`). LOCKED (`docs/agent/invariants.lock`): a builder
// never edits this file; changing an invariant is the owner's act.
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SRC, importSpecifiers, parseSource, sourceFiles, srcRel } from './sourceScan'

const COMMAND_DIRS = ['main/remote/commands/', 'main/api/commands/']
const TAGS_STORE = 'main/persistence/tags'

/** The imports of `file` (its text given) that land on the tags store. */
function tagsStoreImports(file: string, text?: string): string[] {
  return importSpecifiers(parseSource(file, text))
    .filter((spec) => spec.startsWith('.'))
    .filter((spec) => srcRel(resolve(dirname(file), spec)).replace(/\.(ts|js)$/, '') === TAGS_STORE)
}

describe('commands never import the tags store (I16)', () => {
  it('a probe importing the store by value, type, re-export, `.js` or dynamic import is reported', () => {
    const file = resolve(SRC, 'main/remote/commands/probe.ts')
    const text = [
      "import { createTagsStore } from '../../persistence/tags'",
      "import type { TagsStore } from '../../persistence/tags.ts'",
      "export { TAG_ERROR } from '../../persistence/tags'",
      "import { z } from '../../persistence/tags.js'",
      "const lazy = () => import('../../persistence/tags')",
      "// import { x } from '../../persistence/tags'",
      "import { y } from '../../persistence/tagsIpc'"
    ].join('\n')
    expect(tagsStoreImports(file, text)).toHaveLength(5)
  })

  it.each(COMMAND_DIRS)('no non-test file under src/%s imports it', (dir) => {
    const files = sourceFiles().filter((f) => srcRel(f).startsWith(dir))
    expect(files.length).toBeGreaterThan(0)
    const hits = files.flatMap((f) => tagsStoreImports(f).map((spec) => `${srcRel(f)} → ${spec}`))
    expect(hits).toEqual([])
  })
})
