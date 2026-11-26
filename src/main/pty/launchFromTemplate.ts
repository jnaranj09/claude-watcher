// `session:launch-from-template` — the renderer sends an id + the operator's session name;
// MAIN resolves cwd / model / permissionMode / effort from its own validated store, so flag values never
// cross the seam. Parse first (untrusted arg), then look up (existence is the store's call).
import { SessionLaunchFromTemplateSchema } from '../../shared/schemas/launch'
import { TEMPLATE_ERROR, type TemplatesStore } from '../persistence/templates'
import type { LaunchRequest } from './launchSession'

/** `cwdOverride` (the phone's launch folder, already checked by the caller) replaces the template's
 *  folder; absent, the template's own is used and nothing changes for existing callers. */
export function resolveTemplateLaunch(
  store: Pick<TemplatesStore, 'get'>,
  raw: unknown,
  cwdOverride?: string
): LaunchRequest {
  const { templateId, name } = SessionLaunchFromTemplateSchema.parse(raw)
  const template = store.get(templateId)
  if (template === null) throw new Error(TEMPLATE_ERROR.notFound)
  return {
    cwd: cwdOverride ?? template.cwd,
    name,
    templateId: template.id,
    flags: {
      model: template.model,
      permissionMode: template.permissionMode,
      effort: template.effort
    }
  }
}
