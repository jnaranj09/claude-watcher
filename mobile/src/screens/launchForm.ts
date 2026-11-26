// The launch sheet's form (spec CUJ 4): a template, a name, a folder, and the template's `$n`
// arguments. Pure: what is valid, and the `sessions.launch` body it makes. Main re-checks
// everything; this only keeps an empty form from being sent.
import type { ApiTemplate } from '@shared/schemas/api'
import type { Folder, LaunchRequest } from './remoteData'

export type FolderChoice = { kind: 'recent'; path: string } | { kind: 'typed'; path: string }

export interface LaunchForm {
  template: ApiTemplate | null
  name: string
  folder: FolderChoice | null
  args: string[]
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
  // A template with no prompt takes no arguments; one with a prompt needs every `$n` filled.
  return (
    template.params.length === 0 ||
    (args.length === template.params.length && args.every((a) => a.trim() !== ''))
  )
}

export function toRequest(form: LaunchForm): LaunchRequest | null {
  if (!canLaunch(form) || form.template === null || form.folder === null) return null
  const folder: Folder =
    form.folder.kind === 'recent'
      ? { recent: form.folder.path }
      : { typed: form.folder.path.trim() }
  return {
    templateId: form.template.id,
    name: form.name.trim(),
    folder,
    args: form.template.params.length === 0 ? [] : form.args
  }
}
