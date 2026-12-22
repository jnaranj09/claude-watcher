// Programmatic API — `POST /v1/sessions`. The one WRITE the API has: it creates a card from a
// template the operator already wrote in the app, and starts claude on that template's own
// initial prompt.
//
// THE PROMPT IS NEVER THE CALLER'S. A client sends a template id and a list of arg VALUES; the
// prose is the template's resolved prompt (its own `initialPrompt`, or the text of the shortcut it
// links to), authored in the app and validated when it was saved. That is the whole security
// posture of this route: an HTTP caller can fill `$1..$n` in a sentence the operator wrote, not
// hand claude a sentence of its own. Each value is then held to the prompt's OWN rules — count,
// then max length, then control characters, then the ANCHORED regex (`compileParamPattern` wraps
// and anchors so a template author cannot forget to; a pattern that does not compile refuses every
// value; a null pattern is any text, held to its max length). The one owner of that decision is
// `planTemplatePrompt` (`../templateLaunch`), shared with the phone and desktop doors.
//
// The decision ORDER matters and is the thing the tests pin: every gate that can refuse the
// request runs BEFORE `requestLaunch`, so a refused create never leaves a half-made card on the
// operator's board. `awaitSessionId` is the only await after the launch, and its timeout is a 504
// — the card exists, the caller just did not get its id in time. (Main spawns the pty inside
// `requestLaunch`, so the binding is already there and the await resolves at once.)
//
// NEVER-LOG-THE-VALUE: the body carries an operator-typed `name` and the arg values, and the
// expansion carries the template's prose. The only line this file logs is a bare `code=`.
// [.claude/rules/zod-boundaries.md; src/shared/schemas/api.ts; src/shared/prompt/templateArgs.ts]
import {
  EmptySchema,
  SessionsCreateBodySchema,
  SessionsCreateOutputSchema
} from '../../../shared/schemas/api'
import { isFolderMissing } from '../../pty/launchSession'
import { scriptedFlagsOf } from '../../../shared/launch/scriptedFlags'
import { defineCommand, type ApiErr } from '../registry'
import { planTemplatePrompt, planToApiErr, templateWorkspace } from '../templateLaunch'

const err = (status: ApiErr['status'], code: ApiErr['code'], path?: string): ApiErr => ({
  ok: false,
  status,
  code,
  ...(path !== undefined ? { path } : {})
})

export const sessionsCreateCommand = defineCommand({
  id: 'sessions.create',
  method: 'POST',
  path: '/v1/sessions',
  summary:
    'Create a card from a template and start claude on its initial prompt (409 if its shortcut link is broken)',
  description:
    "The prompt is the template's own `initialPrompt`, or the text of the shortcut it links to (both " +
    'written in the app; `GET /v1/templates` shows the one a create runs). `args` fill `$1..$n` in order; ' +
    "each value must match the param's regex (none for any text) and max length. The card lands in the template's " +
    'workspace, or the active one for a global template. Returns once the session id is bound (≤ 5 s). ' +
    '409 `template_prompt_broken`: the template takes its prompt from a shortcut that was deleted or ' +
    'no longer fits it (`promptBroken` in `GET /v1/templates`); the operator fixes the template in the app. ' +
    "409 `folder_missing`: the template's folder no longer exists (deleted, renamed or unmounted). " +
    '503 `hooks_unavailable`: the app is not receiving claude hooks (its hook server is not listening: ' +
    'port taken, server error, or still starting), so the card could never report a status — retry ' +
    'once the app shows its hooks healthy.',
  params: EmptySchema,
  query: EmptySchema,
  body: SessionsCreateBodySchema,
  output: SessionsCreateOutputSchema,
  successStatus: 201,
  errorStatuses: [400, 401, 404, 409, 503, 504],
  async handler(ctx, { body }) {
    const template = ctx.templates.get(body.templateId)
    if (template === null) return err(404, 'template_not_found')
    // The prompt (`planTemplatePrompt`): a template with no prompt is a UI-only template, so a run
    // is 400 `template_has_no_prompt` (its own code, not an `arg_invalid` the caller cannot act
    // on); a broken shortcut link is 409 `template_prompt_broken`; then count, length, pattern, the
    // expansion and the flag guard. An HTTP caller sends no version: it runs what the template
    // holds now.
    const prompt = planTemplatePrompt(template, ctx.shortcuts.list(), {
      kind: 'run',
      args: body.args
    })
    if (!prompt.ok) return planToApiErr(prompt)
    // UX-11 — the template's folder must still exist. node-pty spawns into a missing cwd without
    // throwing: the child fails its chdir and exits, and the caller used to get a 201 for a card
    // that flashed and died. 409, not 400: the request is well-formed, the WORLD disagrees, and
    // retrying cannot fix it — the operator re-creates the folder or edits the template. It comes
    // BEFORE the 503s. The launch service
    // refuses the same folder again (the backstop for the moment between here and the launch).
    if (!ctx.isDirectory(template.cwd)) return err(409, 'folder_missing')
    // 503s are RETRYABLE and come last among the refusals.
    if (!ctx.claudeVersionAllowsLaunch()) return err(503, 'claude_version')
    // SEC-6 — the hook port is held by another program (or the server failed), so main would
    // spawn claude WITHOUT `--settings` and the card could never move. A 201 for a card nobody can
    // watch is the silent failure the server-health banner exists to prevent; an HTTP caller never
    // sees that banner, so it gets this code. Retryable: freeing the port and restarting fixes it.
    if (!ctx.hooksListening()) return err(503, 'hooks_unavailable')
    // No window needed: main spawns the pty itself (spec 2026-11-25 §2). `no_window` only without a
    // hub (SMOKE). `sessions.list`, `.get` and `.events` keep theirs.
    const launcher = ctx.launcher()
    if (launcher === null) return err(503, 'no_window')
    // A template's own scope, else the active workspace: `templateWorkspace`.
    const scope = templateWorkspace(ctx, template)
    if (!scope.ok) return scope
    const workspaceId = scope.workspaceId
    let launched: { terminalId: string }
    try {
      launched = launcher.requestLaunch({
        cwd: template.cwd,
        name: body.name,
        templateId: template.id,
        flags: {
          model: template.model,
          permissionMode: template.permissionMode,
          effort: template.effort
        },
        initialPrompt: prompt.initialPrompt,
        workspaceId,
        // Scripted sessions (ADR 0005): the template's flags ride the launch; absent stays absent.
        ...scriptedFlagsOf(template)
      })
    } catch (e) {
      // The launch service's own preflight (the backstop for a folder that vanished since the
      // check above). Anything else is not ours to name: rethrow → the router's 500 `internal`.
      if (isFolderMissing(e)) return err(409, 'folder_missing')
      throw e
    }
    const { terminalId } = launched
    try {
      const sessionId = await launcher.awaitSessionId(terminalId, ctx.spawnTimeoutMs)
      return { ok: true, status: 201, body: { sessionId, terminalId, workspaceId } }
    } catch {
      // The thrown value is DROPPED: it is the seam's own Error and can quote the launch. The
      // card itself is real and stays on the board — only the binding did not arrive in time.
      ctx.log('[claude-watcher][api] code=spawn_timeout')
      return err(504, 'spawn_timeout')
    }
  }
})
