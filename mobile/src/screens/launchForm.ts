// The launch sheet's form (spec CUJ 4): a template (or `No template`, a plain claude in the folder,
// like the desktop's folder pick), a name, a folder, and the template's `$n` arguments. Pure: which
// templates the shown workspace offers, what is valid, and the `sessions.launch` body it makes.
// Main re-checks everything; this only keeps an empty form from being sent.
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

export function canLaunch(form: LaunchForm): boolean {
  const { template, name, folder, args } = form
  if (template === null || folder === null) return false
  if (name.trim() === '' || folder.path.trim() === '') return false
  if (template === NO_TEMPLATE) return true
  // A template with no prompt takes no arguments; one with a prompt needs every `$n` filled.
  return (
    template.params.length === 0 ||
    (args.length === template.params.length && args.every((a) => a.trim() !== ''))
  )
}

export function toRequest(form: LaunchForm): LaunchRequest | null {
  const { template, folder } = form
  if (!canLaunch(form) || template === null || folder === null) return null
  const where: Folder =
    folder.kind === 'recent' ? { recent: folder.path } : { typed: folder.path.trim() }
  const base = {
    name: form.name.trim(),
    folder: where,
    ...(form.workspaceId !== undefined ? { workspaceId: form.workspaceId } : {})
  }
  if (template === NO_TEMPLATE) return { ...base, args: [] }
  return {
    templateId: template.id,
    ...base,
    args: template.params.length === 0 ? [] : form.args
  }
}
