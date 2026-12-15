// Invariant I3 of a template's prompt from a shortcut (spec 2026-12-14 "Invariants", owner G5):
// `planTemplatePrompt` with `skip` never returns a prompt; with `run` it never returns ok without
// one; a wrong `promptVersion` is `prompt_changed` for both kinds; and every door (HTTP create,
// phone `sessions.launch`, desktop `CH.sessionLaunchFromTemplate`) passes the plan's prompt to its
// launch request unchanged. LOCKED (`docs/agent/invariants.lock`): a builder never edits this
// file; changing an invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Shortcut } from '../../shared/schemas/shortcut'
import type { Template } from '../../shared/schemas/template'
import type { ArgRule } from '../../shared/schemas/argRule'
import { resolveTemplatePrompt } from '../../shared/prompt/templatePrompt'
import { planTemplatePrompt, promptVersion, type PromptChoice } from './templateLaunch'
import { makeFakeContext } from './testSupport'
import { sessionsCreateCommand } from './commands/sessionsCreate'
import { sessionsLaunchCommand } from '../remote/commands/sessionsLaunch'
import { handleLaunchFromTemplate } from '../ipc/launchFromTemplateIpc'

const FREE: ArgRule = { label: 'Value', pattern: null, maxLength: 200 }
const TICKET: ArgRule = { label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 10 }

const BASE: Template = {
  id: 'tpl',
  name: 'api',
  cwd: '/w',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: [],
  promptShortcutId: null,
  favorite: false
}

function shortcut(
  id: string,
  text: string,
  params: ArgRule[],
  workspaceId: string | null
): Shortcut {
  return { id, name: id, alias: id, text, params, workspaceId, favorite: false }
}

// ── the plan, over random templates, shortcut lists and choices ─────────────────────────────

const shortcutArb = fc
  .record({
    id: fc.constantFrom('s1', 's2'),
    text: fc.constantFrom('Fix $1', 'plain', 'a $*', '-a', '$1 now'),
    withRules: fc.boolean(),
    workspaceId: fc.constantFrom(null, 'w1', 'w2')
  })
  .map(({ id, text, withRules, workspaceId }) =>
    shortcut(id, text, withRules && text.includes('$1') ? [FREE] : [], workspaceId)
  )

/** Inline (with and without a `$1`), none, or a link to `s1` (present, absent or not
 *  qualifying, depending on the shortcut list drawn beside it). */
const templateArb = fc
  .record({
    prompt: fc.constantFrom('inline_arg', 'inline_plain', 'none', 'link'),
    workspaceId: fc.constantFrom(null, 'w1', 'w2')
  })
  .map(({ prompt, workspaceId }): Template => ({ ...BASE, workspaceId, ...promptFields(prompt) }))

function promptFields(
  prompt: string
): Pick<Template, 'initialPrompt' | 'params' | 'promptShortcutId'> {
  switch (prompt) {
    case 'inline_arg':
      return { initialPrompt: 'Work on $1', params: [TICKET], promptShortcutId: null }
    case 'inline_plain':
      return { initialPrompt: 'Look around', params: [], promptShortcutId: null }
    case 'link':
      return { initialPrompt: null, params: [], promptShortcutId: 's1' }
    default:
      return { initialPrompt: null, params: [], promptShortcutId: null }
  }
}

const argsArb = fc.array(
  fc.oneof(fc.string({ maxLength: 12 }), fc.constantFrom('HT-1', '-x', ' -x', 'fix it')),
  { maxLength: 2 }
)

type VersionKind = 'absent' | 'match' | 'wrong'
const versionArb = fc.constantFrom<VersionKind>('absent', 'match', 'wrong')

/** The `promptVersion` field a choice carries: none, the template's current one, or another. */
function versionField(
  kind: VersionKind,
  template: Template,
  shortcuts: readonly Shortcut[]
): { promptVersion?: string } {
  const current = promptVersion(resolveTemplatePrompt(template, shortcuts))
  switch (kind) {
    case 'absent':
      return {}
    case 'match':
      return { promptVersion: current }
    case 'wrong':
      return { promptVersion: `${current}0` }
  }
}

const worldArb = fc.record({
  template: templateArb,
  shortcuts: fc.uniqueArray(shortcutArb, { maxLength: 2, selector: (s) => s.id }),
  args: argsArb
})

const RUNS = { numRuns: 500 }

describe('planTemplatePrompt (I3)', () => {
  it('skip with a matching or absent version is ok with no prompt', () => {
    fc.assert(
      fc.property(worldArb, fc.constantFrom<VersionKind>('absent', 'match'), (w, version) => {
        const choice: PromptChoice = {
          kind: 'skip',
          ...versionField(version, w.template, w.shortcuts)
        }
        expect(planTemplatePrompt(w.template, w.shortcuts, choice)).toEqual({
          ok: true,
          initialPrompt: null
        })
      }),
      RUNS
    )
  })

  it('run is never ok with no prompt', () => {
    fc.assert(
      fc.property(worldArb, versionArb, (w, version) => {
        const choice: PromptChoice = {
          kind: 'run',
          args: w.args,
          ...versionField(version, w.template, w.shortcuts)
        }
        const r = planTemplatePrompt(w.template, w.shortcuts, choice)
        expect(r.ok && r.initialPrompt === null).toBe(false)
      }),
      RUNS
    )
  })

  it('a wrong version is prompt_changed for run and for skip', () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const wrong = versionField('wrong', w.template, w.shortcuts)
        const run: PromptChoice = { kind: 'run', args: w.args, ...wrong }
        const skip: PromptChoice = { kind: 'skip', ...wrong }
        expect(planTemplatePrompt(w.template, w.shortcuts, run)).toMatchObject({
          ok: false,
          code: 'prompt_changed'
        })
        expect(planTemplatePrompt(w.template, w.shortcuts, skip)).toMatchObject({
          ok: false,
          code: 'prompt_changed'
        })
      }),
      RUNS
    )
  })
})

// ── every door passes the plan's prompt through unchanged ───────────────────────────────────

const LINKED: Template = { ...BASE, id: 'linked', name: 'linked', promptShortcutId: 's1' }
const INLINE: Template = {
  ...BASE,
  id: 'inline',
  name: 'inline',
  initialPrompt: 'Work on $1',
  params: [TICKET]
}
const S1 = shortcut('s1', 'Fix $1 today', [FREE], null)

/** A template, its shortcut list, and run args the plan accepts. */
const DOOR_CASES: { label: string; template: Template; args: string[] }[] = [
  { label: 'an inline prompt', template: INLINE, args: ['HT-1'] },
  { label: 'a prompt from a shortcut', template: LINKED, args: ['the login bug'] }
]

/** The plan's `initialPrompt` for an accepted choice, or the refusal code as a string. */
function plannedPrompt(template: Template, choice: PromptChoice): string | null {
  const r = planTemplatePrompt(template, [S1], choice)
  return r.ok ? r.initialPrompt : `refused:${r.code}`
}

/** The desktop door's stores: the one template, and the shortcut list holding `S1`. */
function desktopDeps(template: Template): {
  templates: { get: (id: string) => Template | null }
  shortcuts: { list: () => Shortcut[] }
} {
  return {
    templates: { get: (id: string) => (id === template.id ? template : null) },
    shortcuts: { list: () => [S1] }
  }
}

describe('every door passes the plan through (I3)', () => {
  it.each(DOOR_CASES)('HTTP create: $label', async ({ template, args }) => {
    const f = makeFakeContext({ templates: [template], shortcuts: [S1] })
    await sessionsCreateCommand.handler?.(f.ctx, {
      params: {},
      query: {},
      body: { templateId: template.id, name: 'n', args }
    })
    expect(f.launcher.launches.map((l) => l.initialPrompt ?? null)).toEqual([
      plannedPrompt(template, { kind: 'run', args })
    ])
  })

  it.each(DOOR_CASES)('phone sessions.launch, run: $label', async ({ template, args }) => {
    const f = makeFakeContext({ templates: [template], shortcuts: [S1], recentFolders: ['/work'] })
    const version = promptVersion(resolveTemplatePrompt(template, [S1]))
    await sessionsLaunchCommand.handler?.(f.ctx, {
      params: {},
      query: {},
      body: {
        templateId: template.id,
        name: 'n',
        folder: { recent: '/work' },
        prompt: { kind: 'run', args, promptVersion: version }
      }
    })
    expect(f.hubLaunches.map((l) => l.initialPrompt ?? null)).toEqual([
      plannedPrompt(template, { kind: 'run', args, promptVersion: version })
    ])
  })

  it.each(DOOR_CASES)('phone sessions.launch, skip: $label', async ({ template }) => {
    const f = makeFakeContext({ templates: [template], shortcuts: [S1], recentFolders: ['/work'] })
    const version = promptVersion(resolveTemplatePrompt(template, [S1]))
    await sessionsLaunchCommand.handler?.(f.ctx, {
      params: {},
      query: {},
      body: {
        templateId: template.id,
        name: 'n',
        folder: { recent: '/work' },
        prompt: { kind: 'skip', promptVersion: version }
      }
    })
    expect(f.hubLaunches.map((l) => l.initialPrompt ?? null)).toEqual([
      plannedPrompt(template, { kind: 'skip', promptVersion: version })
    ])
  })

  it.each(DOOR_CASES)('desktop launch from template, run: $label', ({ template, args }) => {
    const req = handleLaunchFromTemplate(
      { templateId: template.id, name: 'n', prompt: { kind: 'run', args } },
      desktopDeps(template)
    )
    expect(req.initialPrompt ?? null).toBe(plannedPrompt(template, { kind: 'run', args }))
  })

  it.each(DOOR_CASES)('desktop launch from template, skip: $label', ({ template }) => {
    const req = handleLaunchFromTemplate(
      { templateId: template.id, name: 'n', prompt: { kind: 'skip' } },
      desktopDeps(template)
    )
    expect(req.initialPrompt ?? null).toBe(plannedPrompt(template, { kind: 'skip' }))
  })
})
