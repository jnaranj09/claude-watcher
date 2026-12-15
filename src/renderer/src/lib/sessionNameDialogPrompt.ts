// F8 — the template prompt part the name dialog shows. A plain type module, so the launch flow
// (lib/namePromptFlow.ts) and the dialog's parts share it without lib importing a component.
import type { ArgRule } from '../../../shared/schemas/argRule'

/** A template's resolved prompt: `ready` asks for its values, `broken` offers Skip prompt only.
 *  Absent = no prompt (today's dialog). */
export type SessionNameDialogPrompt =
  | { kind: 'ready'; text: string; params: ArgRule[] }
  | { kind: 'broken' }
