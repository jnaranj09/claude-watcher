// What every door that launches a template (HTTP create `commands/sessionsCreate.ts`, phone
// `remote/commands/sessionsLaunch.ts`, desktop `CH.sessionLaunchFromTemplate`) shares about it: the
// ONE plan that decides its prompt (`planTemplatePrompt`), the version a list sends so a launch can
// tell the prompt changed under it (`promptVersion`), and the workspace the card lands in. One copy,
// so a door cannot drift from the others (spec 2026-12-14 "Main: the launch plan").
//
// NEVER-LOG-THE-VALUE: nothing here logs; a refusal names a code and a PATH only.
import { createHash } from 'node:crypto'
import { expandResolvedPrompt } from '../../shared/prompt/templateArgs'
import {
  resolveTemplatePrompt,
  type ResolvedTemplatePrompt
} from '../../shared/prompt/templatePrompt'
import type { Shortcut } from '../../shared/schemas/shortcut'
import type { Template } from '../../shared/schemas/template'
import type { ApiContext, ApiErr } from './registry'

const err = (status: ApiErr['status'], code: ApiErr['code'], path?: string): ApiErr => ({
  ok: false,
  status,
  code,
  ...(path !== undefined ? { path } : {})
})

/** The first 16 hex characters of the sha256 of the resolved prompt's JSON. Every kind has one
 *  (`none` and `broken` too), so a change of kind changes it. `resolveTemplatePrompt` builds
 *  `ready` with a fixed key order, so the same prompt hashes the same whatever its source. */
export function promptVersion(resolved: ResolvedTemplatePrompt): string {
  return createHash('sha256').update(JSON.stringify(resolved)).digest('hex').slice(0, 16)
}

/** What a door asks of the template's prompt: run it with these values, or skip it. A door that
 *  showed the prompt first (the phone) sends the version it showed. */
export type PromptChoice =
  | { kind: 'run'; args: readonly string[]; promptVersion?: string }
  | { kind: 'skip'; promptVersion?: string }

export type PlanCode =
  | 'prompt_changed'
  | 'template_has_no_prompt'
  | 'template_prompt_broken'
  | 'arg_invalid'
  | 'prompt_too_long'

export type PlanResult =
  | { ok: true; initialPrompt: string | null }
  | { ok: false; code: PlanCode; path?: string }

/** The prompt a launch of `template` starts with, or the refusal. Rows in this order: a version
 *  that is not the current one, skip, then run on none / broken / ready. */
export function planTemplatePrompt(
  template: Template,
  shortcuts: readonly Shortcut[],
  choice: PromptChoice
): PlanResult {
  const resolved = resolveTemplatePrompt(template, shortcuts)
  if (choice.promptVersion !== undefined && choice.promptVersion !== promptVersion(resolved)) {
    return { ok: false, code: 'prompt_changed' }
  }
  if (choice.kind === 'skip') return { ok: true, initialPrompt: null }
  switch (resolved.kind) {
    case 'none':
      return { ok: false, code: 'template_has_no_prompt' }
    case 'broken':
      return { ok: false, code: 'template_prompt_broken' }
    case 'ready': {
      const expanded = expandResolvedPrompt(resolved, choice.args)
      return expanded.ok ? { ok: true, initialPrompt: expanded.value } : expanded
    }
  }
}

/** A plan refusal as the HTTP and phone doors answer it: 409 when the template changed or its
 *  prompt is broken (the request is fine, the operator's config disagrees), else 400. */
export function planToApiErr(r: { ok: false; code: PlanCode; path?: string }): ApiErr {
  switch (r.code) {
    case 'prompt_changed':
    case 'template_prompt_broken':
      return err(409, r.code, r.path)
    case 'template_has_no_prompt':
    case 'arg_invalid':
    case 'prompt_too_long':
      return err(400, r.code, r.path)
  }
}

/** The workspace a template's card lands in: its own scope, or for a GLOBAL one (null) whatever
 *  the operator is looking at. A scope that no longer exists is refused rather than silently
 *  redirected to the active workspace — a card appearing somewhere the template does not belong is
 *  worse than a 400 the caller can fix by re-scoping the template. */
export function templateWorkspace(
  ctx: Pick<ApiContext, 'workspaces'>,
  template: Template
): { ok: true; workspaceId: string } | ApiErr {
  if (template.workspaceId === null) return { ok: true, workspaceId: ctx.workspaces.activeId() }
  if (ctx.workspaces.get(template.workspaceId) === null) {
    return err(400, 'template_workspace_gone')
  }
  return { ok: true, workspaceId: template.workspaceId }
}
