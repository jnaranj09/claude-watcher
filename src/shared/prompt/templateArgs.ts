// The argument checks a template's prompt shares across its three doors (HTTP create, phone launch,
// desktop launch), plus the renderer's and phone's pre-checks. ONE copy, so the security guard
// below (a caller's value must never put a flag in front of claude) cannot drift between doors.
// Pure: no HTTP status, no Node, no Electron (`src/shared/` is imported by the phone app too).
//
// NEVER-LOG-THE-VALUE: nothing here logs; a refusal names a PATH only.
import { compileParamPattern, type ArgRule } from '../schemas/argRule'
import { expand } from './expand'

export type ArgCheckCode = 'arg_invalid' | 'prompt_too_long'

/** Count, then length, then control characters, then the anchored regex (skipped when the
 *  pattern is null: "any text"). `path` names the offending index. Values are never logged or
 *  echoed. */
export function validateArgs(
  params: readonly ArgRule[],
  args: readonly string[]
): { ok: true } | { ok: false; code: 'arg_invalid'; path: string } {
  const bad = (path: string): { ok: false; code: 'arg_invalid'; path: string } => ({
    ok: false,
    code: 'arg_invalid',
    path
  })
  if (args.length !== params.length) return bad('args')
  for (let i = 0; i < args.length; i++) {
    const param = params[i]
    const value = args[i]
    if (param === undefined || value === undefined) return bad(`args.${i}`)
    if (value.length > param.maxLength) return bad(`args.${i}`)
    // Control characters are refused HERE, per index, even though `expand` refuses them too: an
    // operator's pattern can happily admit one (`.` matches ESC, `[^\n]` matches BEL), and the
    // expander reports an index only for a MISSING arg — so without this check the caller is
    // told "something in `args`" and has to guess which value. `expand`'s check stays as the
    // backstop; it also serves the renderer's expander box, which never runs `validateArgs`.
    if (/\p{Cc}/u.test(value)) return bad(`args.${i}`)
    if (param.pattern === null) continue
    const re = compileParamPattern(param.pattern)
    // A pattern that does not compile refuses EVERY value. The schema already rejects such a
    // pattern on save, so this is the fail-closed backstop for a file edited by hand.
    if (re === null || !re.test(value)) return bad(`args.${i}`)
  }
  return { ok: true }
}

/** The resolved prompt with `args` filled in: count, length, pattern (`validateArgs`), the
 *  expansion, then the guard on the RESULT. */
export function expandResolvedPrompt(
  resolved: { text: string; params: readonly ArgRule[] },
  args: readonly string[]
): { ok: true; value: string } | { ok: false; code: ArgCheckCode; path?: string } {
  const checked = validateArgs(resolved.params, args)
  if (!checked.ok) return checked
  const expanded = expand(resolved.text, args)
  if (!expanded.ok) {
    // `too_long` is the ONE expander failure that is not about a single value: the caps compose
    // (a ≤ 2000-char prompt plus ≤ 200-char values can exceed 2000), so it names no path. Every
    // other failure is about the values as a whole — the expander reports an INDEX only for a
    // MISSING arg, which `validateArgs` has already refused — so it is `args`.
    return expanded.error.code === 'too_long'
      ? { ok: false, code: 'prompt_too_long' }
      : { ok: false, code: 'arg_invalid', path: 'args' }
  }
  // THE GUARD BELONGS ON THE RESULT, not on the template text. A prompt that STARTS with `-` is
  // refused at save (claude would parse it as a flag), but a placeholder-first text (`$1 …`, or
  // just `$1`) passes that gate and the CALLER's value lands in front of it — so a free pattern
  // (`.+`, or Any text) would let `--dangerously-skip-permissions` reach claude as the last argv
  // token. A flag is worse than a sentence, and "a caller fills a sentence, never hands claude
  // one" is the whole posture of every door. The index of the leading placeholder is not cheaply
  // knowable here (`$7` may be what sits first), so the path is the whole `args` field.
  // `composeClaudeCommand` also emits ` -- ` before the positional prompt; that is the belt to
  // this brace, and it covers every launch path rather than just these.
  if (/^\s*-/.test(expanded.value)) return { ok: false, code: 'arg_invalid', path: 'args' }
  return { ok: true, value: expanded.value }
}
