// Which shortcut a template's prompt may come from, and the prompt a template resolves to. Pure
// (shared by main's stores and doors, the renderer and the phone): no Node, no Electron.
import type { ArgRule } from '../schemas/argRule'
import { scanPlaceholders, type Shortcut } from '../schemas/shortcut'
import type { Template } from '../schemas/template'

export type QualifyReason = 'rest' | 'rules' | 'leading_dash' | 'scope'

/** Whether `shortcut` may be the prompt of a template in `templateWorkspaceId`. Checked in this
 *  order: `$*` in the text, rules not one per distinct `$n`, a text that starts with `-` (the
 *  launch guard's test), a shortcut scope the template is outside of. */
export function qualifiesForTemplate(
  shortcut: Pick<Shortcut, 'text' | 'params' | 'workspaceId'>,
  templateWorkspaceId: string | null
): { ok: true } | { ok: false; reason: QualifyReason } {
  const { numbers, rest } = scanPlaceholders(shortcut.text)
  if (rest) return { ok: false, reason: 'rest' }
  if (shortcut.params.length !== numbers.size) return { ok: false, reason: 'rules' }
  if (/^\s*-/.test(shortcut.text)) return { ok: false, reason: 'leading_dash' }
  if (shortcut.workspaceId !== null && shortcut.workspaceId !== templateWorkspaceId) {
    return { ok: false, reason: 'scope' }
  }
  return { ok: true }
}

export type ResolvedTemplatePrompt =
  | { kind: 'none' }
  | { kind: 'ready'; text: string; params: ArgRule[] }
  | { kind: 'broken'; reason: 'missing' | 'unqualified' }

/** The prompt a template launches with: its own, its shortcut's when it qualifies, none, or broken. */
export function resolveTemplatePrompt(
  template: Pick<Template, 'initialPrompt' | 'params' | 'promptShortcutId' | 'workspaceId'>,
  shortcuts: readonly Shortcut[]
): ResolvedTemplatePrompt {
  // Key order of `params` is part of `promptVersion` (a hash of the JSON), so build it explicitly.
  const ready = (text: string, params: readonly ArgRule[]): ResolvedTemplatePrompt => ({
    kind: 'ready',
    text,
    params: params.map((p) => ({ label: p.label, pattern: p.pattern, maxLength: p.maxLength }))
  })
  if (template.promptShortcutId !== null) {
    const shortcut = shortcuts.find((s) => s.id === template.promptShortcutId)
    if (shortcut === undefined) return { kind: 'broken', reason: 'missing' }
    if (!qualifiesForTemplate(shortcut, template.workspaceId).ok) {
      return { kind: 'broken', reason: 'unqualified' }
    }
    return ready(shortcut.text, shortcut.params)
  }
  if (template.initialPrompt !== null) return ready(template.initialPrompt, template.params)
  return { kind: 'none' }
}
