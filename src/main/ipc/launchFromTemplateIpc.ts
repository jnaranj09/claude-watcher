// The desktop door of `CH.sessionLaunchFromTemplate`: parse the untrusted arg once, look the
// template up, plan its prompt with the same plan the HTTP and phone doors use, and hand back the
// launch request. Its own file so the door has a `main-unit` test; `registerLaunchIpc.ts` is the
// only caller and runs this BEFORE the claude-version gate (template and plan refusals come first).
//
// NEVER-LOG-THE-VALUE: a refusal is an Error whose message is a bare code.
import { SessionLaunchFromTemplateSchema } from '../../shared/schemas/launch'
import { planTemplatePrompt } from '../api/templateLaunch'
import { TEMPLATE_ERROR, type TemplatesStore } from '../persistence/templates'
import type { ShortcutsStore } from '../persistence/shortcuts'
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
