// What an HTTP create (`commands/sessionsCreate.ts`) and a phone launch (`remote/commands/sessionsLaunch.ts`)
// share about a template: its arg values, the prompt they expand into, and the workspace the card
// lands in. ONE copy, so the security guard below (a caller's value must never put a flag in front of
// claude) cannot drift between the two doors. Codes are the HTTP ones.
//
// NEVER-LOG-THE-VALUE: nothing here logs; a refusal names a PATH only.
import { expand } from '../../shared/prompt/expand'
import { compileParamPattern, type Template } from '../../shared/schemas/template'
import type { ApiContext, ApiErr } from './registry'

const err = (status: ApiErr['status'], code: ApiErr['code'], path?: string): ApiErr => ({
  ok: false,
  status,
  code,
  ...(path !== undefined ? { path } : {})
})

/** Count, then length, then control characters, then the anchored regex. `path` names the
 *  offending index. Values are never logged or echoed. */
export function validateArgs(
  template: Template,
  args: readonly string[]
): { ok: true } | { ok: false; path: string } {
  if (args.length !== template.params.length) return { ok: false, path: 'args' }
  for (let i = 0; i < args.length; i++) {
    const param = template.params[i]
    const value = args[i]
    if (param === undefined || value === undefined) return { ok: false, path: `args.${i}` }
    if (value.length > param.maxLength) return { ok: false, path: `args.${i}` }
    // Control characters are refused HERE, per index, even though `expand` refuses them too: an
    // operator's pattern can happily admit one (`.` matches ESC, `[^\n]` matches BEL), and the
    // expander reports an index only for a MISSING arg — so without this check the caller is
    // told "something in `args`" and has to guess which value. `expand`'s check stays as the
    // backstop; it also serves the renderer's expander box, which never runs `validateArgs`.
    if (/\p{Cc}/u.test(value)) return { ok: false, path: `args.${i}` }
    // Interim (Task 5 deletes this function): a null pattern is "any text", only the length cap applies.
    if (param.pattern === null) continue
    const re = compileParamPattern(param.pattern)
    // A pattern that does not compile refuses EVERY value. The template schema already rejects
    // such a pattern on save, so this is the fail-closed backstop for a file edited by hand.
    if (re === null || !re.test(value)) return { ok: false, path: `args.${i}` }
  }
  return { ok: true }
}

/** The template's prompt with `args` filled in: count, length, pattern (`validateArgs`), the
 *  expansion, then the guard on the RESULT. The template must have a prompt. */
export function expandTemplatePrompt(
  template: Template,
  args: readonly string[]
): { ok: true; value: string } | ApiErr {
  if (template.initialPrompt === null) return err(400, 'template_has_no_prompt')
  const checked = validateArgs(template, args)
  if (!checked.ok) return err(400, 'arg_invalid', checked.path)
  const expanded = expand(template.initialPrompt, args)
  if (!expanded.ok) {
    // `too_long` is the ONE expander failure that is not about a single value: the caps compose
    // (a ≤ 2000-char prompt plus ≤ 200-char values can exceed 2000), so it names no path. Every
    // other failure is about the values as a whole — the expander reports an INDEX only for a
    // MISSING arg, which `validateArgs` has already refused — so it is `args`.
    return expanded.error.code === 'too_long'
      ? err(400, 'prompt_too_long')
      : err(400, 'arg_invalid', 'args')
  }
  // THE GUARD BELONGS ON THE RESULT, not on the template text. `InitialPromptSchema` refuses a
  // prompt that STARTS with `-` (claude would parse it as a flag), but a placeholder-first
  // template (`$1 …`, or just `$1`) passes that gate and the CALLER's value lands in front of
  // it — so a free pattern (`.+`, a plausible "ticket title" param) would let
  // `--dangerously-skip-permissions` reach claude as the last argv token. A flag is worse than
  // a sentence, and "a caller fills a sentence, never hands claude one" is the whole posture of
  // both doors. The index of the leading placeholder is not cheaply knowable here (`$7` may be
  // what sits first), so the path is the whole `args` field. `composeClaudeCommand` also emits
  // ` -- ` before the positional prompt; that is the belt to this brace, and it covers every
  // launch path rather than just these.
  if (/^\s*-/.test(expanded.value)) return err(400, 'arg_invalid', 'args')
  return { ok: true, value: expanded.value }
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
