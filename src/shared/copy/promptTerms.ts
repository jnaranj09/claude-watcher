// The words both apps use for a template's prompt launch (spec 2026-12-14 "template prompt from a
// shortcut", `## Copy`). One owner; the desktop dialog and the phone sheet read these. Never a
// value, name or prompt text inside a message.
import type { ArgRule } from '../schemas/argRule'
import { PLACEHOLDER_RE } from '../schemas/shortcut'
import { expandResolvedPrompt, validateArgs } from '../prompt/templateArgs'

export const PROMPT_TERMS = {
  initialPrompt: 'Initial prompt',
  skipPrompt: 'Skip prompt',
  brokenDesktop:
    "This template's prompt is missing: its shortcut is gone or no longer fits. Fix it in Templates, or start without it.",
  brokenPhone: "This template's prompt is missing. Fix it on the desktop.",
  promptChanged: 'The prompt changed on the desktop. Check it and launch again.',
  tooLongWithValues: 'The prompt is too long with these values. Shorten a value.',
  argInvalid: 'A value does not fit its parameter. Check the values and try again.',
  noPromptAnyMore: 'This template has no prompt any more. Close this and start it again.'
} as const

const field = (i: number, rule: ArgRule | undefined): string => `$${i + 1} ${rule?.label ?? ''}`

/** The first problem with one value, as a sentence, or null. */
function valueProblem(i: number, rule: ArgRule, value: string): string | null {
  if (value.trim() === '')
    return `${field(i, rule)} is empty. Fill every value, or press Skip prompt.`
  if (value.length > rule.maxLength) return `${field(i, rule)} is too long.`
  if (!validateArgs([rule], [value]).ok) return `${field(i, rule)} does not match its pattern.`
  return null
}

/** The line for a result that starts with `-`: names the first `$n` in the text. */
function leadingDashLine(text: string, params: readonly ArgRule[]): string {
  const first = [...text.matchAll(PLACEHOLDER_RE)]
    .map((m) => m[1])
    .find((t) => t !== undefined && t !== '$' && t !== '*')
  const i = first === undefined ? 0 : Number(first) - 1
  return `The prompt would start with -. Change ${field(i, params[i])}.`
}

/** The first problem with `args` against `resolved`, as the spec's exact sentence, or null.
 *  Per index in order: empty, too long, control character or pattern miss; then the expansion. */
export function argProblemLine(
  resolved: { text: string; params: readonly ArgRule[] },
  args: readonly string[]
): string | null {
  const { params } = resolved
  for (const [i, rule] of params.entries()) {
    const line = valueProblem(i, rule, args[i] ?? '')
    if (line !== null) return line
  }
  const r = expandResolvedPrompt(resolved, args)
  if (r.ok) return null
  if (r.code === 'prompt_too_long') return PROMPT_TERMS.tooLongWithValues
  if (r.path === 'args' && args.length === params.length) {
    return leadingDashLine(resolved.text, params)
  }
  return null
}
