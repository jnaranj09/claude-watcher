// The one launch plan for a template's prompt (spec 2026-12-14 "Main: the launch plan"): its rows
// in table order, the version a list sends and a launch sends back, and how the HTTP and phone
// doors answer a refusal.
import { describe, expect, it } from 'vitest'
import { resolveTemplatePrompt } from '../../shared/prompt/templatePrompt'
import type { ArgRule } from '../../shared/schemas/argRule'
import type { Shortcut } from '../../shared/schemas/shortcut'
import type { Template } from '../../shared/schemas/template'
import { planTemplatePrompt, planToApiErr, promptVersion, type PlanCode } from './templateLaunch'

const TICKET: ArgRule = { label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 10 }
const FREE: ArgRule = { label: 'Value', pattern: null, maxLength: 200 }

const NONE: Template = {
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
const INLINE: Template = { ...NONE, initialPrompt: 'Work on $1', params: [TICKET] }
const LINKED: Template = { ...NONE, promptShortcutId: 's1' }
const S1: Shortcut = {
  id: 's1',
  name: 'work',
  alias: 'work',
  text: 'Work on $1',
  params: [TICKET],
  workspaceId: null,
  favorite: false
}

const version = (t: Template, shortcuts: readonly Shortcut[] = []): string =>
  promptVersion(resolveTemplatePrompt(t, shortcuts))

describe('planTemplatePrompt, rows in order', () => {
  it('a version that is not the current one is prompt_changed, before every other row', () => {
    const wrong = { promptVersion: 'ffffffffffffffff' }
    expect(planTemplatePrompt(LINKED, [], { kind: 'skip', ...wrong })).toEqual({
      ok: false,
      code: 'prompt_changed'
    })
    expect(planTemplatePrompt(NONE, [], { kind: 'run', args: [], ...wrong })).toEqual({
      ok: false,
      code: 'prompt_changed'
    })
    expect(planTemplatePrompt(INLINE, [], { kind: 'run', args: ['bad'], ...wrong })).toEqual({
      ok: false,
      code: 'prompt_changed'
    })
  })

  it('skip on a broken template is ok with no prompt', () => {
    expect(
      planTemplatePrompt(LINKED, [], { kind: 'skip', promptVersion: version(LINKED) })
    ).toEqual({ ok: true, initialPrompt: null })
  })

  it('run on a template with no prompt is template_has_no_prompt', () => {
    expect(planTemplatePrompt(NONE, [], { kind: 'run', args: [] })).toEqual({
      ok: false,
      code: 'template_has_no_prompt'
    })
  })

  it('run on a broken template is template_prompt_broken', () => {
    expect(planTemplatePrompt(LINKED, [], { kind: 'run', args: ['HT-1'] })).toEqual({
      ok: false,
      code: 'template_prompt_broken'
    })
  })

  it('run on a ready prompt expands it with the values', () => {
    expect(planTemplatePrompt(LINKED, [S1], { kind: 'run', args: ['HT-1'] })).toEqual({
      ok: true,
      initialPrompt: 'Work on HT-1'
    })
  })

  it('run on a ready prompt with a value its rule refuses is arg_invalid at the index', () => {
    expect(planTemplatePrompt(INLINE, [], { kind: 'run', args: ['nope'] })).toEqual({
      ok: false,
      code: 'arg_invalid',
      path: 'args.0'
    })
  })

  it('run on a ready prompt whose expansion passes the cap is prompt_too_long', () => {
    const long: Template = { ...NONE, initialPrompt: `${'x'.repeat(1900)} $1`, params: [FREE] }
    expect(planTemplatePrompt(long, [], { kind: 'run', args: ['y'.repeat(200)] })).toEqual({
      ok: false,
      code: 'prompt_too_long'
    })
  })
})

describe('prompt_changed when the template changed since the version was read', () => {
  it.each([
    { label: 'became none', before: INLINE, after: NONE, shortcuts: [] },
    { label: 'became broken', before: LINKED, after: LINKED, shortcuts: [] },
    { label: 'gained a prompt', before: NONE, after: INLINE, shortcuts: [] }
  ])('$label', ({ before, after, shortcuts }) => {
    // `before` is read with `S1` present; `after` is planned against `shortcuts`.
    const shown = version(before, [S1])
    expect(planTemplatePrompt(after, shortcuts, { kind: 'skip', promptVersion: shown })).toEqual({
      ok: false,
      code: 'prompt_changed'
    })
  })
})

describe('promptVersion', () => {
  it('same resolved prompt, same version, whatever the source', () => {
    expect(version(INLINE)).toBe(version(LINKED, [S1]))
  })

  it('is 16 lowercase hex characters for every kind', () => {
    for (const v of [version(NONE), version(INLINE), version(LINKED)]) {
      expect(v).toMatch(/^[0-9a-f]{16}$/)
    }
  })

  it('differs between kinds and between texts', () => {
    const other: Template = { ...INLINE, initialPrompt: 'Look at $1' }
    expect(new Set([version(NONE), version(INLINE), version(LINKED), version(other)]).size).toBe(4)
  })

  it.each([
    { field: 'label', rule: { ...TICKET, label: 'Issue' } },
    { field: 'pattern', rule: { ...TICKET, pattern: '[A-Z]+' } },
    { field: 'Any text', rule: { ...TICKET, pattern: null } },
    { field: 'maxLength', rule: { ...TICKET, maxLength: 11 } }
  ])('differs when only a param changes ($field), the text staying the same', ({ rule }) => {
    const changed: Template = { ...INLINE, params: [rule] }
    expect(version(changed)).not.toBe(version(INLINE))
  })
})

describe('planToApiErr', () => {
  it.each<{ code: PlanCode; status: number }>([
    { code: 'prompt_changed', status: 409 },
    { code: 'template_prompt_broken', status: 409 },
    { code: 'template_has_no_prompt', status: 400 },
    { code: 'arg_invalid', status: 400 },
    { code: 'prompt_too_long', status: 400 }
  ])('$code is $status', ({ code, status }) => {
    expect(planToApiErr({ ok: false, code })).toEqual({ ok: false, status, code })
  })

  it('keeps the path', () => {
    expect(planToApiErr({ ok: false, code: 'arg_invalid', path: 'args.1' })).toEqual({
      ok: false,
      status: 400,
      code: 'arg_invalid',
      path: 'args.1'
    })
  })
})
