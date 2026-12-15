// Invariant I1 of a template's prompt from a shortcut (spec 2026-12-14 "Invariants", model
// `LinksValid`): through the app, within one run while every write succeeds, every template's
// `promptShortcutId` names a shortcut that qualifies for the template's workspace. Property over
// random sequences of store saves, deletes, re-scopes and workspace cascades, run against the two
// real stores wired to each other the way `src/main/index.ts` wires them (late-bound closures).
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
//
// Fault check (run by hand, not committed): remove each of `rest`, `rules`, `leading_dash`,
// `scope` from the shortcut save check, then from the template save check; this test must go red
// each time. Filter the reason where each STORE calls `qualifiesForTemplate` (for example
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
import { scanPlaceholders, type Shortcut } from '../../src/shared/schemas/shortcut'
import type { Template } from '../../src/shared/schemas/template'
import type { ArgRule } from '../../src/shared/schemas/argRule'
import { qualifiesForTemplate } from '../../src/shared/prompt/templatePrompt'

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

/** Both stores in memory, each reading the other through a closure bound after both exist. */
function makeWorld(): World {
  const nextId = { value: '' }
  let templates: TemplatesStore | null = null
  let shortcuts: ShortcutsStore | null = null
  templates = createTemplatesStore({
    newId: () => nextId.value,
    shortcutLookup: (id: string): Shortcut | null => shortcuts?.get(id) ?? null
  })
  shortcuts = createShortcutsStore({
    newId: () => nextId.value,
    templatesUsing: (id: string): Template[] =>
      templates?.list().filter((t) => t.promptShortcutId === id) ?? []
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
})
