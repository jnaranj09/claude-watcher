// Invariant I1 of a template's prompt from a shortcut (spec 2026-12-14 "Invariants", model
// `LinksValid`): through the app, within one run while every write succeeds, every template's
// `promptShortcutId` names a shortcut that qualifies for the template's workspace. Property over
// random sequences of store saves, deletes, re-scopes and workspace cascades, run against the two
// real stores wired to each other through `promptLinkLookups`, the seam `src/main/index.ts` uses.
// A second property starts from templates already linked, so every random shortcut edit meets a
// link: an edit that would break one must be refused with `shortcut_in_use`, and each of the four
// reasons must be met at least once in the run.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
//
// Fault check (run by hand, not committed): remove each of `rest`, `rules`, `leading_dash`,
// `scope` from the shortcut save check, then from the template save check; this test must go red
// each time (the seeded property catches the shortcut side every run). Filter the reason where each STORE calls `qualifiesForTemplate` (for example
// `if (!q.ok && q.reason !== 'rest') throw …`), never inside `qualifiesForTemplate` itself: this
// test's oracle calls the same function, so a fault put there would blind it.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  createShortcutsStore,
  SHORTCUT_ERROR,
  type ShortcutsStore
} from '../../src/main/persistence/shortcuts'
import {
  createTemplatesStore,
  TEMPLATE_ERROR,
  type TemplatesStore
} from '../../src/main/persistence/templates'
import { promptLinkLookups } from '../../src/main/persistence/promptLinkLookups'
import { scanPlaceholders } from '../../src/shared/schemas/shortcut'
import type { Template } from '../../src/shared/schemas/template'
import type { ArgRule } from '../../src/shared/schemas/argRule'
import { qualifiesForTemplate, type QualifyReason } from '../../src/shared/prompt/templatePrompt'

const SHORTCUT_IDS = ['s1', 's2'] as const
const TEMPLATE_IDS = ['t1', 't2'] as const
const WORKSPACES = [null, 'w1', 'w2'] as const
const KNOWN_CODES = new Set<string>([
  ...Object.values(TEMPLATE_ERROR),
  ...Object.values(SHORTCUT_ERROR)
])

type Action =
  | {
      kind: 'shortcut_save'
      id: string
      text: string
      withRules: boolean
      workspaceId: string | null
    }
  | { kind: 'shortcut_remove'; id: string }
  | {
      kind: 'template_save'
      id: string
      prompt: 'inline' | 'none' | 'link'
      linkId: string
      workspaceId: string | null
    }
  | { kind: 'template_remove'; id: string }
  | { kind: 'cascade'; workspaceId: string }

const shortcutIdArb = fc.constantFrom(...SHORTCUT_IDS)
const templateIdArb = fc.constantFrom(...TEMPLATE_IDS)
const workspaceArb = fc.constantFrom(...WORKSPACES)

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({
    kind: fc.constant('shortcut_save'),
    id: shortcutIdArb,
    text: fc.constantFrom('a $1', 'a $*', '-a', ' -a', 'plain', 'b $1 $2'),
    withRules: fc.boolean(),
    workspaceId: workspaceArb
  }),
  fc.record({ kind: fc.constant('shortcut_remove'), id: shortcutIdArb }),
  fc.record({
    kind: fc.constant('template_save'),
    id: templateIdArb,
    prompt: fc.constantFrom('inline', 'none', 'link'),
    linkId: shortcutIdArb,
    workspaceId: workspaceArb
  }),
  fc.record({ kind: fc.constant('template_remove'), id: templateIdArb }),
  fc.record({ kind: fc.constant('cascade'), workspaceId: fc.constantFrom('w1', 'w2') })
)

interface World {
  templates: TemplatesStore
  shortcuts: ShortcutsStore
  /** The id the next create mints (each store's `newId`). */
  nextId: { value: string }
}

/** Both stores in memory, each reading the other through the app's late-bound lookups. */
function makeWorld(): World {
  const nextId = { value: '' }
  let templates: TemplatesStore | null = null
  let shortcuts: ShortcutsStore | null = null
  const lookups = promptLinkLookups({ templates: () => templates, shortcuts: () => shortcuts })
  templates = createTemplatesStore({
    newId: () => nextId.value,
    shortcutLookup: lookups.shortcutLookup
  })
  shortcuts = createShortcutsStore({
    newId: () => nextId.value,
    templatesUsing: lookups.templatesUsing
  })
  return { templates, shortcuts, nextId }
}

function rulesFor(text: string, withRules: boolean): ArgRule[] {
  const n = withRules ? scanPlaceholders(text).numbers.size : 0
  return Array.from({ length: n }, () => ({ label: 'a', pattern: null, maxLength: 200 }))
}

/** Create when the id is not in the store yet (the store mints it through `newId`), else update. */
function idField(exists: boolean, id: string, world: World): { id?: string } {
  world.nextId.value = id
  return exists ? { id } : {}
}

function templatePromptFields(
  a: Extract<Action, { kind: 'template_save' }>
): Pick<Template, 'initialPrompt' | 'params' | 'promptShortcutId'> {
  switch (a.prompt) {
    case 'inline':
      return {
        initialPrompt: 'do $1',
        params: [{ label: 'a', pattern: null, maxLength: 200 }],
        promptShortcutId: null
      }
    case 'none':
      return { initialPrompt: null, params: [], promptShortcutId: null }
    case 'link':
      return { initialPrompt: null, params: [], promptShortcutId: a.linkId }
  }
}

function apply(world: World, a: Action): void {
  switch (a.kind) {
    case 'shortcut_save':
      world.shortcuts.save({
        ...idField(world.shortcuts.get(a.id) !== null, a.id, world),
        name: a.id,
        alias: a.id,
        text: a.text,
        params: rulesFor(a.text, a.withRules),
        workspaceId: a.workspaceId
      })
      return
    case 'shortcut_remove':
      world.shortcuts.remove(a.id)
      return
    case 'template_save':
      world.templates.save({
        ...idField(world.templates.get(a.id) !== null, a.id, world),
        name: a.id,
        cwd: '/w',
        model: null,
        permissionMode: null,
        effort: null,
        workspaceId: a.workspaceId,
        ...templatePromptFields(a)
      })
      return
    case 'template_remove':
      world.templates.remove(a.id)
      return
    case 'cascade':
      world.templates.removeByWorkspace(a.workspaceId)
      world.shortcuts.removeByWorkspace(a.workspaceId)
      return
  }
}

/** Runs one action. Returns null when it went through, or the refusal's code; a throw that is
 *  not one of the stores' codes is returned as `unexpected`. */
function step(world: World, a: Action): string | null {
  try {
    apply(world, a)
    return null
  } catch (e) {
    return e instanceof Error && KNOWN_CODES.has(e.message) ? e.message : 'unexpected'
  }
}

/** Every template whose link names a missing shortcut, or one that does not qualify for it. */
function brokenLinks(world: World): string[] {
  return world.templates
    .list()
    .filter((t) => t.promptShortcutId !== null)
    .filter((t) => {
      const s = world.shortcuts.get(t.promptShortcutId ?? '')
      return s === null || !qualifiesForTemplate(s, t.workspaceId).ok
    })
    .map((t) => t.id)
}

describe('template prompt links stay valid through the stores (I1)', () => {
  it('after every action, every linked template names a shortcut that qualifies for it', () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 40 }), (actions) => {
        const world = makeWorld()
        for (const a of actions) {
          expect(step(world, a)).not.toBe('unexpected')
          expect(brokenLinks(world)).toEqual([])
        }
      }),
      { numRuns: 500 }
    )
  })

  it('from linked templates, every shortcut edit that would break a link is refused; the rest go through', () => {
    const seen = new Set<QualifyReason>()
    const editArb = fc.record({
      kind: fc.constant('shortcut_save' as const),
      id: shortcutIdArb,
      text: fc.constantFrom('a $1', 'a $*', '-a', ' -a', 'plain', 'b $1 $2'),
      withRules: fc.boolean(),
      workspaceId: workspaceArb
    })
    fc.assert(
      fc.property(fc.array(editArb, { minLength: 1, maxLength: 20 }), (edits) => {
        const world = makeWorld()
        // s1 global with one rule, s2 scoped to w1; t1 (w1) links s1, t2 (w1) links s2.
        for (const a of seedActions()) expect(step(world, a)).toBeNull()
        for (const a of edits) {
          const reason = firstBreak(world, a)
          if (reason !== null) seen.add(reason)
          expect(step(world, a)).toBe(reason === null ? null : SHORTCUT_ERROR.inUse)
          expect(brokenLinks(world)).toEqual([])
        }
      }),
      { numRuns: 300 }
    )
    expect([...seen].sort()).toEqual(['leading_dash', 'rest', 'rules', 'scope'])
  })
})

function seedActions(): Action[] {
  return [
    { kind: 'shortcut_save', id: 's1', text: 'a $1', withRules: true, workspaceId: null },
    { kind: 'shortcut_save', id: 's2', text: 'plain', withRules: false, workspaceId: 'w1' },
    { kind: 'template_save', id: 't1', prompt: 'link', linkId: 's1', workspaceId: 'w1' },
    { kind: 'template_save', id: 't2', prompt: 'link', linkId: 's2', workspaceId: 'w1' }
  ]
}

/** Why the edit would break the link of a template that uses the shortcut, or null when it fits
 *  every one. The oracle reads the templates store, never the shortcut store's own check. */
function firstBreak(
  world: World,
  a: Extract<Action, { kind: 'shortcut_save' }>
): QualifyReason | null {
  const edited = { text: a.text, params: rulesFor(a.text, a.withRules), workspaceId: a.workspaceId }
  for (const t of world.templates.list().filter((x) => x.promptShortcutId === a.id)) {
    const q = qualifiesForTemplate(edited, t.workspaceId)
    if (!q.ok) return q.reason
  }
  return null
}
