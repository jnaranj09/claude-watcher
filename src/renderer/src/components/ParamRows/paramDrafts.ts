// Parameter-row drafts shared by the template form and the shortcut form: PURE helpers, no React.
import { scanPlaceholders } from '../../../../shared/schemas/shortcut'
import { TEMPLATE_PARAM_VALUE_MAX_LENGTH, type ArgRule } from '../../../../shared/schemas/argRule'

/** One parameter row as the form holds it: every text field a STRING, because that is what a text
 *  box gives back. `maxLength` becomes a number only when the form validates, where a value that
 *  is not a whole number in range is refused with copy instead of silently becoming NaN.
 *  `anyText` on means `pattern: null` on save (the pattern text is kept, not shown). */
export interface ParamDraft {
  label: string
  pattern: string
  maxLength: string
  anyText: boolean
}

/** What a fresh template row starts at — long enough for a ticket key or a short branch name. */
export const DEFAULT_PARAM_MAX = '50'

/** How many parameter rows the text asks for. `$$` is an escaped `$` and never counts;
 *  `scanPlaceholders` already knows that, so "what is a placeholder" stays asked in ONE place. */
export function placeholderCount(text: string): number {
  return scanPlaceholders(text).numbers.size
}

/** The rows the text asks for, keeping what the operator already typed: extra rows are trimmed
 *  off the end, missing ones padded with an empty row starting at `newMax`. PURE: the forms call
 *  it on every keystroke. */
export function syncParamRows(
  rows: ParamDraft[],
  count: number,
  newMax: string = DEFAULT_PARAM_MAX
): ParamDraft[] {
  const out = rows.slice(0, count)
  while (out.length < count) {
    out.push({ label: '', pattern: '', maxLength: newMax, anyText: false })
  }
  return out
}

export function toParamDraft(rule: ArgRule): ParamDraft {
  return {
    label: rule.label,
    pattern: rule.pattern ?? '',
    maxLength: String(rule.maxLength),
    anyText: rule.pattern === null
  }
}

/** Label, pattern and max length all blank and Any text off. A max length alone is content. */
export function isRowEmpty(row: ParamDraft): boolean {
  return (
    row.label.trim() === '' && row.pattern === '' && row.maxLength.trim() === '' && !row.anyText
  )
}

/** A label, and either a pattern or Any text. */
export function isRowComplete(row: ParamDraft): boolean {
  return row.label.trim() !== '' && (row.anyText || row.pattern !== '')
}

/** The rule a row saves as. An empty max length saves the cap, 200. The schema still checks the
 *  rest (a bad number or pattern is refused there). */
export function rowToRule(row: ParamDraft): ArgRule {
  return {
    label: row.label.trim(),
    pattern: row.anyText ? null : row.pattern,
    maxLength: row.maxLength.trim() === '' ? TEMPLATE_PARAM_VALUE_MAX_LENGTH : Number(row.maxLength)
  }
}

/** The copy for main's bare `param_pattern_invalid` refusal, on both forms. */
export const PARAM_PATTERN_INVALID_COPY = 'A parameter pattern does not compile.'
