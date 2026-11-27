// Remote command `sessions.launch`: the phone launches a template, or with no template a plain
// `claude` (the desktop's folder pick), into a folder, in the workspace it shows. The decision
// order mirrors the HTTP create (`api/commands/sessionsCreate.ts`): every gate that can refuse runs
// BEFORE the launch, so a refused request never leaves a half-made card.
//
// THE PROMPT IS NEVER THE PHONE'S: it sends a template id and arg VALUES, held to the template
// param's own rules; the prose is the template's own `initialPrompt`.
//
// THE FOLDER (T-P8): `{recent}` must be one of `folders.recent`; `{typed}` is the ONE path an
// outside caller may put in a spawn cwd (technical-taste §7, owner-approved 2026-11-25), so main
// resolves it and checks it: absolute, exists, is a directory. NEVER-LOG-THE-VALUE: the folder, the
// name and the args are operator content.
import { isAbsolute, resolve } from 'node:path'
import {
  EmptySchema,
  SessionsLaunchBodySchema,
  type SessionsLaunchBody,
  TerminalIdBodySchema
} from '../../../shared/schemas/api'
import { isFolderMissing, type LaunchRequest } from '../../pty/launchSession'
import { resolveTemplateLaunch } from '../../pty/launchFromTemplate'
import { expandTemplatePrompt, templateWorkspace } from '../../api/templateLaunch'
import type { Template } from '../../../shared/schemas/template'
import { defineCommand, type ApiContext, type ApiErr } from '../../api/registry'

const err = (status: ApiErr['status'], code: ApiErr['code'], path?: string): ApiErr => ({
  ok: false,
  status,
  code,
  ...(path !== undefined ? { path } : {})
})

/** The folder to spawn in, or the refusal. */
function resolveFolder(
  ctx: ApiContext,
  folder: { recent: string } | { typed: string }
): { ok: true; cwd: string } | ApiErr {
  if ('recent' in folder) {
    return ctx.recentFolders().includes(folder.recent)
      ? { ok: true, cwd: folder.recent }
      : err(400, 'folder_not_recent', 'folder.recent')
  }
  // Absolute, then resolved (`..` collapsed), then an existing directory. A NUL byte is never a path.
  if (folder.typed.includes('\u0000') || !isAbsolute(folder.typed))
    return err(409, 'folder_missing')
  const cwd = resolve(folder.typed)
  return ctx.isDirectory(cwd) ? { ok: true, cwd } : err(409, 'folder_missing')
}

/** A template with a prompt takes its args (the shared expansion and flag guard); one without takes
 *  none. The prompt is the template's own: only `$1..$n` are the phone's. */
function resolvePrompt(
  template: Template,
  args: readonly string[]
): { ok: true; initialPrompt?: string } | ApiErr {
  if (template.initialPrompt === null) {
    return args.length > 0 ? err(400, 'arg_invalid', 'args') : { ok: true }
  }
  const prompt = expandTemplatePrompt(template, args)
  return prompt.ok ? { ok: true, initialPrompt: prompt.value } : prompt
}

/** The workspace the card lands in. The phone sends the one it shows: it must exist, and a
 *  template scoped to another workspace is `template_not_found` there (the phone lists only global
 *  templates and the shown workspace's own). Without it: the template's own scope, else active. */
function landingWorkspace(
  ctx: ApiContext,
  template: Template | null,
  workspaceId: string | undefined
): { ok: true; workspaceId: string } | ApiErr {
  if (workspaceId === undefined) {
    return template === null
      ? { ok: true, workspaceId: ctx.workspaces.activeId() }
      : templateWorkspace(ctx, template)
  }
  if (ctx.workspaces.get(workspaceId) === null) return err(404, 'workspace_not_found')
  if (template !== null && template.workspaceId !== null && template.workspaceId !== workspaceId) {
    return err(404, 'template_not_found')
  }
  return { ok: true, workspaceId }
}

/** The launch itself: the template's flags and prompt, or the plain folder flow. */
function launchRequest(
  ctx: ApiContext,
  template: Template | null,
  body: SessionsLaunchBody,
  cwd: string
): { ok: true; request: LaunchRequest } | ApiErr {
  if (template === null) {
    return body.args.length > 0
      ? err(400, 'arg_invalid', 'args')
      : { ok: true, request: { cwd, name: body.name } }
  }
  const prompt = resolvePrompt(template, body.args)
  if (!prompt.ok) return prompt
  return {
    ok: true,
    request: {
      ...resolveTemplateLaunch(ctx.templates, { templateId: template.id, name: body.name }, cwd),
      ...(prompt.initialPrompt !== undefined ? { initialPrompt: prompt.initialPrompt } : {})
    }
  }
}

/** Every gate that can refuse, in order, before the launch: template, folder, prompt args, then the
 *  retryable 503s, then the workspace. */
function plan(
  ctx: ApiContext,
  body: SessionsLaunchBody
): { ok: true; request: LaunchRequest } | ApiErr {
  const template = body.templateId === undefined ? null : ctx.templates.get(body.templateId)
  if (body.templateId !== undefined && template === null) return err(404, 'template_not_found')
  const folder = resolveFolder(ctx, body.folder)
  if (!folder.ok) return folder
  const launch = launchRequest(ctx, template, body, folder.cwd)
  if (!launch.ok) return launch
  // 503s are retryable and come last among the refusals.
  if (!ctx.claudeVersionAllowsLaunch()) return err(503, 'claude_version')
  if (!ctx.hooksListening()) return err(503, 'hooks_unavailable')
  const scope = landingWorkspace(ctx, template, body.workspaceId)
  if (!scope.ok) return scope
  return { ok: true, request: { ...launch.request, workspaceId: scope.workspaceId } }
}

export const sessionsLaunchCommand = defineCommand({
  id: 'sessions.launch',
  mirrors: ['sessionLaunchFromTemplate', 'sessionLaunch'],
  method: 'POST',
  path: '/remote/sessions/launch',
  summary: 'Launch a template, or a plain session, into a recent or typed folder',
  params: EmptySchema,
  query: EmptySchema,
  body: SessionsLaunchBodySchema,
  output: TerminalIdBodySchema,
  successStatus: 201,
  errorStatuses: [400, 404, 409, 500, 503],
  async handler(ctx, { body }) {
    const planned = plan(ctx, body)
    if (!planned.ok) return planned
    try {
      const { terminalId } = ctx.hub.launchAndSpawn(planned.request)
      return { ok: true, status: 201, body: { terminalId } }
    } catch (e) {
      // The launch service's own preflight (the folder vanished since the check above).
      if (isFolderMissing(e)) return err(409, 'folder_missing')
      throw e
    }
  }
})
