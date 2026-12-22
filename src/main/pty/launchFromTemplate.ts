// A template's launch request: MAIN resolves cwd / model / permissionMode / effort from its own
// validated store, so flag values never cross the seam. The caller has parsed its untrusted input
// already (the desktop door in `ipc/launchFromTemplateIpc.ts`, the phone in `sessionsLaunch.ts`);
// existence is the store's call.
import { TEMPLATE_ERROR, type TemplatesStore } from '../persistence/templates'
import { scriptedFlagsOf } from '../../shared/launch/scriptedFlags'
import type { LaunchRequest } from './launchSession'

/** `cwdOverride` (the phone's launch folder, already checked by the caller) replaces the template's
 *  folder; absent, the template's own is used and nothing changes for existing callers. */
export function resolveTemplateLaunch(
  store: Pick<TemplatesStore, 'get'>,
  { templateId, name }: { templateId: string; name: string },
  cwdOverride?: string
): LaunchRequest {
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
    },
    // Scripted sessions (ADR 0005): the template's flags ride the launch; absent stays absent.
    ...scriptedFlagsOf(template)
  }
}
