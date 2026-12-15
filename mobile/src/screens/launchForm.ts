// The launch sheet's form (spec CUJ 4): a template (or `No template`, a plain claude in the folder,
// like the desktop's folder pick), a name, a folder, the values of the template's prompt. Pure: which
// templates the shown workspace offers, what is valid, and the `sessions.launch` body it makes.
// Main re-checks everything; this only keeps an empty form from being sent.
import { argProblemLine } from '@shared/copy/promptTerms'
import { expandResolvedPrompt } from '@shared/prompt/templateArgs'
import type { ApiTemplate } from '@shared/schemas/api'
import { SESSION_NAME_MAX_LENGTH } from '@shared/schemas/launch'
import type { Folder, LaunchRequest } from './remoteData'

export type FolderChoice = { kind: 'recent'; path: string } | { kind: 'typed'; path: string }

/** The `No template` choice: no template id is sent, so main launches a plain claude. */
export const NO_TEMPLATE = 'none' as const
export type TemplateChoice = ApiTemplate | typeof NO_TEMPLATE

export interface LaunchForm {
  template: TemplateChoice | null
  name: string
  folder: FolderChoice | null
  args: string[]
  /** The workspace the phone shows; absent while the list is not loaded. */
  workspaceId?: string
}

/** What the shown workspace offers, like the desktop's `+ New session`: global templates plus its
 *  own. Another workspace's template is never listed (main would refuse it there). */
export function visibleTemplates(
  templates: readonly ApiTemplate[],
  workspaceId: string | undefined
): ApiTemplate[] {
  return templates.filter((t) => t.workspaceId === null || t.workspaceId === workspaceId)
}

/** The name a folder launch starts with: the folder's last part, like the desktop's prefill,
 *  cut to the session name limit. */
export function folderName(path: string): string {
  const trimmed = path.trim()
  return (trimmed.split('/').filter(Boolean).pop() ?? trimmed).slice(0, SESSION_NAME_MAX_LENGTH)
}

/** The folder a template starts in: its own, as a recent folder when main listed it, else typed. */
export function defaultFolder(template: ApiTemplate, recent: readonly string[]): FolderChoice {
  return recent.includes(template.cwd)
    ? { kind: 'recent', path: template.cwd }
    : { kind: 'typed', path: template.cwd }
}

/** What a template's prompt is: asked for (`ready`), missing (`broken`: the shortcut is gone or no
 *  longer fits), or none. A plain launch has no prompt either. */
export type PromptState = 'ready' | 'broken' | 'none'

export function promptState(template: TemplateChoice | null): PromptState {
  if (template === null || template === NO_TEMPLATE) return 'none'
  if (template.promptBroken) return 'broken'
  return template.initialPrompt === null ? 'none' : 'ready'
}

/** The parameters the sheet asks values for: only a ready prompt has any. */
export function askedParams(template: TemplateChoice | null): ApiTemplate['params'] {
  return template !== null && template !== NO_TEMPLATE && promptState(template) === 'ready'
    ? template.params
    : []
}

/** The first problem with the values, as the shared sentence, or null. `null` is also the answer
 *  for no prompt or a broken one: it does not say Launch is possible, `canRun` does. */
export function launchProblem(form: LaunchForm): string | null {
  const { template, args } = form
  if (template === null || template === NO_TEMPLATE || promptState(template) !== 'ready') {
    return null
  }
  return argProblemLine({ text: template.initialPrompt ?? '', params: template.params }, args)
}

/** The values are good: no problem line AND the expansion is accepted. The line also refuses a
 *  blank Any text value (main accepts one); the expansion also refuses a count of values that
 *  differs from the params, for which the line answers null. */
export function canRun(form: LaunchForm): boolean {
  const { template, args } = form
  if (template === null || template === NO_TEMPLATE || promptState(template) !== 'ready') {
    return false
  }
  const resolved = { text: template.initialPrompt ?? '', params: template.params }
  return expandResolvedPrompt(resolved, args).ok && argProblemLine(resolved, args) === null
}

/** A name and a folder are set (the part of the form every launch needs). */
function hasTarget(form: LaunchForm): boolean {
  const { template, name, folder } = form
  return template !== null && folder !== null && name.trim() !== '' && folder.path.trim() !== ''
}

/** Launch: runs the prompt when the template has a ready one, else starts without. */
export function canLaunch(form: LaunchForm): boolean {
  if (!hasTarget(form)) return false
  return promptState(form.template) === 'ready'
    ? canRun(form)
    : promptState(form.template) !== 'broken'
}

/** Skip prompt: any template or none, with a name and a folder. */
export function canSkip(form: LaunchForm): boolean {
  return hasTarget(form)
}

/** The `sessions.launch` body. A template launch sends its `promptVersion` on both kinds; a plain
 *  launch sends `{ kind: 'skip' }`. `run` needs a ready prompt with good values. */
export function toRequest(form: LaunchForm, action: 'run' | 'skip'): LaunchRequest | null {
  const { template, folder } = form
  if (!hasTarget(form) || template === null || folder === null) return null
  if (action === 'run' && !canRun(form)) return null
  const where: Folder =
    folder.kind === 'recent' ? { recent: folder.path } : { typed: folder.path.trim() }
  const base = {
    name: form.name.trim(),
    folder: where,
    ...(form.workspaceId !== undefined ? { workspaceId: form.workspaceId } : {})
  }
  if (template === NO_TEMPLATE) return { ...base, prompt: { kind: 'skip' } }
  const promptVersion = template.promptVersion
  return {
    templateId: template.id,
    ...base,
    prompt:
      action === 'run'
        ? { kind: 'run', args: form.args, promptVersion }
        : { kind: 'skip', promptVersion }
  }
}

/** After a reload: a value stays when its `$n label` is unchanged, else it is cleared. */
export function keptArgs(
  oldParams: ApiTemplate['params'],
  oldArgs: readonly string[],
  newParams: ApiTemplate['params']
): string[] {
  return newParams.map((p, i) => (oldParams[i]?.label === p.label ? (oldArgs[i] ?? '') : ''))
}
