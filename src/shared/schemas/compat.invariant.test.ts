// Invariant I4 of a template's prompt from a shortcut (spec 2026-12-14 "Invariants",
// technical-taste §6): old files load. Every row today's release can write parses under the new
// schemas, keeps every old key's value, and gets exactly `promptShortcutId: null` (templates) or
// `params: []` (shortcuts). Generators build rows from FROZEN copies of the 2026-12-14 schemas,
// kept below. It must go red with `.default([])` removed from the shortcut's `params`. LOCKED
// (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is the
// owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { z } from 'zod'
import {
  compileParamPattern,
  EFFORT_LEVELS,
  InitialPromptSchema,
  ModelNameSchema,
  PERMISSION_MODES,
  TemplateIdSchema,
  TemplateNameSchema,
  TemplateSchema,
  TemplatesFileSchema
} from './template'
import {
  parseShortcutsFile,
  scanPlaceholders,
  ShortcutAliasSchema,
  ShortcutIdSchema,
  ShortcutNameSchema,
  ShortcutSchema,
  ShortcutTextSchema
} from './shortcut'
import { WorkspaceIdSchema } from './workspace'

// ── frozen copy of the 2026-12-14 schemas; never update ─────────────────────────────────────
// The object shapes, the param rules and the row refine are copied as they stood on origin/main
// on 2026-12-14 (the limits as literals). Leaf field schemas this feature does not change (id,
// name, model, prompt text, alias, phrase text, workspace id) are imported.

const FrozenTemplateParamSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .regex(/^[^\p{Cc}]+$/u, { error: 'must not contain control characters' }),
  pattern: z
    .string()
    .min(1)
    .max(200)
    .refine((p) => compileParamPattern(p) !== null, { error: 'param_pattern_invalid' }),
  maxLength: z.number().int().min(1).max(200)
})

function frozenPromptAndParamsAgree(t: {
  initialPrompt: string | null
  params: unknown[]
}): boolean {
  if (t.initialPrompt === null) return t.params.length === 0
  return scanPlaceholders(t.initialPrompt).numbers.size === t.params.length
}

const FrozenTemplateObjectSchema = z.object({
  id: TemplateIdSchema,
  name: TemplateNameSchema,
  cwd: z.string().min(1),
  model: ModelNameSchema.nullable(),
  permissionMode: z.enum(PERMISSION_MODES).nullable(),
  effort: z.enum(EFFORT_LEVELS).nullable().default(null),
  workspaceId: WorkspaceIdSchema.nullable().default(null),
  initialPrompt: InitialPromptSchema.nullable().default(null),
  params: z.array(FrozenTemplateParamSchema).max(9).default([]),
  favorite: z.boolean().default(false)
})

const FrozenTemplateSchema = FrozenTemplateObjectSchema.refine(frozenPromptAndParamsAgree, {
  error: 'params_mismatch',
  path: ['params']
})

const FrozenShortcutSchema = z.object({
  id: ShortcutIdSchema,
  name: ShortcutNameSchema,
  alias: ShortcutAliasSchema,
  text: ShortcutTextSchema,
  workspaceId: WorkspaceIdSchema.nullable().default(null),
  favorite: z.boolean().default(false)
})

// ── arbitraries: rows the frozen schemas accept, defaulted keys sometimes omitted ───────────

const paramArb = fc.record({
  label: fc.constantFrom('Ticket', 'a', ' Branch name '),
  pattern: fc.constantFrom('.*', '[A-Z]+-\\d+', '[a-z]+'),
  maxLength: fc.integer({ min: 1, max: 200 })
})

/** A prompt from the brief's three, with params that match it. A null prompt sometimes omits
 *  both keys (a row written before the prompt existed). */
const promptPartArb = fc.constantFrom('do $1', 'plain text', null).chain((prompt) =>
  prompt === null
    ? fc.constantFrom<Record<string, unknown>>({}, { initialPrompt: null, params: [] })
    : fc
        .array(paramArb, {
          minLength: scanPlaceholders(prompt).numbers.size,
          maxLength: scanPlaceholders(prompt).numbers.size
        })
        .map((params): Record<string, unknown> => ({ initialPrompt: prompt, params }))
)

const templateBaseArb = fc.record(
  {
    id: fc.string({ minLength: 1, maxLength: 8 }),
    name: fc.constantFrom('api', ' Billing API ', "it's mine"),
    cwd: fc.constantFrom('/w', '/home/dev/a b'),
    model: fc.constantFrom(null, 'opus', 'claude-fable-5[1m]'),
    permissionMode: fc.constantFrom(null, ...PERMISSION_MODES),
    effort: fc.constantFrom(null, ...EFFORT_LEVELS),
    workspaceId: fc.constantFrom(null, 'w1', 'ws-2'),
    favorite: fc.boolean()
  },
  { requiredKeys: ['id', 'name', 'cwd', 'model', 'permissionMode'] }
)

const oldTemplateRowArb = fc
  .tuple(templateBaseArb, promptPartArb)
  .map(([base, prompt]): Record<string, unknown> => ({ ...base, ...prompt }))

const oldShortcutRowArb = fc.record(
  {
    id: fc.string({ minLength: 1, maxLength: 8 }),
    name: fc.constantFrom('Hand off', ' Tests ', "it's mine"),
    alias: fc.constantFrom('ht', 'HT', 'a1', ' Ab '),
    text: fc.constantFrom(
      'do $1',
      'plain text',
      'a $* b',
      'pay $$5',
      '$1 and $2',
      'run the tests '
    ),
    workspaceId: fc.constantFrom(null, 'w1'),
    favorite: fc.boolean()
  },
  { requiredKeys: ['id', 'name', 'alias', 'text'] }
)

const RUNS = { numRuns: 300 }

describe('old files load under the new schemas (I4)', () => {
  it('every old template row parses and keeps its values', () => {
    fc.assert(
      fc.property(oldTemplateRowArb, (row) => {
        expect(TemplateSchema.parse(row)).toStrictEqual({
          ...FrozenTemplateSchema.parse(row),
          promptShortcutId: null
        })
      }),
      RUNS
    )
  })

  it('every old shortcut row parses and keeps its values', () => {
    fc.assert(
      fc.property(oldShortcutRowArb, (row) => {
        expect(ShortcutSchema.parse(row)).toStrictEqual({
          ...FrozenShortcutSchema.parse(row),
          params: []
        })
      }),
      RUNS
    )
  })

  it('a templates file and a shortcuts file of old rows parse whole', () => {
    fc.assert(
      fc.property(
        fc.array(oldTemplateRowArb, { maxLength: 5 }),
        fc.array(oldShortcutRowArb, { maxLength: 5 }),
        (templates, shortcuts) => {
          expect(TemplatesFileSchema.parse({ version: 1, templates }).templates).toStrictEqual(
            templates.map((row) => ({ ...FrozenTemplateSchema.parse(row), promptShortcutId: null }))
          )
          expect(parseShortcutsFile({ version: 3, shortcuts }).shortcuts).toStrictEqual(
            shortcuts.map((row) => ({ ...FrozenShortcutSchema.parse(row), params: [] }))
          )
        }
      ),
      RUNS
    )
  })

  it('a v2 shortcuts file migrates with params []', () => {
    const v2 = {
      version: 2,
      shortcuts: [
        { id: 'a', name: 'Pay', keys: ['Ctrl+Alt+O'], text: 'pay $5' },
        {
          id: 'b',
          name: 'Plain',
          keys: ['Ctrl+Alt+P', 'Ctrl+Alt+Q'],
          text: 'plain',
          workspaceId: 'w1'
        }
      ]
    }
    const migrated = parseShortcutsFile(v2).shortcuts
    expect(migrated.map((s) => s.params)).toEqual([[], []])
    expect(migrated.map((s) => s.text)).toEqual(['pay $$5', 'plain'])
  })
})
