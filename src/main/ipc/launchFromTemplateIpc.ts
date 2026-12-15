// The desktop door of `CH.sessionLaunchFromTemplate`: parse the untrusted arg once, look the
// template up, plan its prompt with the same plan the HTTP and phone doors use, and hand back the
// launch request; `launchFromTemplateRequest` is the whole handler body, so the door ORDER is
// tested too: template and plan refusals come BEFORE the claude-version gate, and nothing spawns
// on any refusal. Its own file so the door has a `main-unit` test; `registerLaunchIpc.ts` is the
// only caller.
//
// NEVER-LOG-THE-VALUE: a refusal is an Error whose message is a bare code.
import { SessionLaunchFromTemplateSchema } from '../../shared/schemas/launch'
import { planTemplatePrompt } from '../api/templateLaunch'
import { TEMPLATE_ERROR, type TemplatesStore } from '../persistence/templates'
import type { ShortcutsStore } from '../persistence/shortcuts'
import { runInAppLaunch, type InAppLaunchDeps } from '../pty/inAppLaunch'
import { resolveTemplateLaunch } from '../pty/launchFromTemplate'
import type { LaunchRequest } from '../pty/launchSession'

export function handleLaunchFromTemplate(
  raw: unknown,
  deps: { templates: Pick<TemplatesStore, 'get'>; shortcuts: Pick<ShortcutsStore, 'list'> }
): LaunchRequest {
  const { templateId, name, prompt } = SessionLaunchFromTemplateSchema.parse(raw)
  const template = deps.templates.get(templateId)
  if (template === null) throw new Error(TEMPLATE_ERROR.notFound)
  const plan = planTemplatePrompt(template, deps.shortcuts.list(), prompt)
  if (!plan.ok) throw new Error(plan.code)
  return {
    ...resolveTemplateLaunch(deps.templates, { templateId, name }),
    initialPrompt: plan.initialPrompt
  }
}

/** The `CH.sessionLaunchFromTemplate` handler body: the request (template, then the plan) first,
 *  then the SAME in-app gate as `session:launch` (claude version, `folder_missing` log) around the
 *  spawn. A refusal before the gate never reaches `launchAndSpawn`. */
export function launchFromTemplateRequest<T>(
  raw: unknown,
  deps: {
    templates: Pick<TemplatesStore, 'get'>
    shortcuts: Pick<ShortcutsStore, 'list'>
    inApp: InAppLaunchDeps
    launchAndSpawn: (req: LaunchRequest) => T
  }
): T {
  const req = handleLaunchFromTemplate(raw, deps)
  return runInAppLaunch(deps.inApp, () => deps.launchAndSpawn(req))
}
