// One argument rule (label, pattern or any text, max length): the shape a template's `params` and a
// shortcut's `params` share. Imports only zod, so template.ts and shortcut.ts can both use it.
// NEVER log a rule value — log path + code only.
import { z } from 'zod'

export const TEMPLATE_PARAM_LABEL_MAX_LENGTH = 30
export const TEMPLATE_PARAM_PATTERN_MAX_LENGTH = 200
export const TEMPLATE_PARAM_VALUE_MAX_LENGTH = 200
export const ARG_RULES_MAX = 9

/** The anchored, unicode-flagged RegExp for a param, or null when the pattern does not compile.
 *  Anchoring is the app's job so a template author cannot forget it — and it is a GUARANTEE, so
 *  the pattern is compiled ON ITS OWN first. Wrapping is not enough by itself: an unbalanced
 *  pattern closes the wrapper's group and escapes the anchors, `a)|(.*` composing to
 *  `^(?:a)|(.*)$` — an alternation anchored on NEITHER branch, matching every value, i.e. a
 *  param that constrains nothing. Such a pattern is invalid standalone, so the first compile
 *  rejects it. */
export function compileParamPattern(pattern: string): RegExp | null {
  try {
    new RegExp(pattern, 'u')
    return new RegExp(`^(?:${pattern})$`, 'u')
  } catch {
    return null
  }
}

/** `pattern: null` means "any text" (only the length cap applies). */
export const ArgRuleSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1)
    .max(TEMPLATE_PARAM_LABEL_MAX_LENGTH)
    .regex(/^[^\p{Cc}]+$/u, { error: 'must not contain control characters' }),
  pattern: z
    .string()
    .min(1)
    .max(TEMPLATE_PARAM_PATTERN_MAX_LENGTH)
    .refine((p) => compileParamPattern(p) !== null, { error: 'param_pattern_invalid' })
    .nullable(),
  maxLength: z.number().int().min(1).max(TEMPLATE_PARAM_VALUE_MAX_LENGTH)
})
export type ArgRule = z.infer<typeof ArgRuleSchema>
