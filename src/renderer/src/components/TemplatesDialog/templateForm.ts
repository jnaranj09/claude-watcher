// Session templates — PURE helpers behind TemplateForm.tsx: the editable draft, its validation
// into a TemplateSaveRequest, dirtiness, and the copy for IPC error codes. No React, no store.
import { STORE_WRITE_FAILED } from '../../../../shared/schemas/storageHealth'
import { STORE_WRITE_FAILED_COPY } from '../../lib/storageHealthCopy'
import type { ArgRule } from '../../../../shared/schemas/argRule'
import { scanPlaceholders, type Shortcut } from '../../../../shared/schemas/shortcut'
import {
  qualifiesForTemplate,
  resolveTemplatePrompt
} from '../../../../shared/prompt/templatePrompt'
import {
  MODEL_ALIASES,
  PERMISSION_MODES,
  EFFORT_LEVELS,
  TEMPLATE_PARAM_VALUE_MAX_LENGTH,
  TemplateSaveSchema,
  compileParamPattern,
  type ModelAlias,
  type PermissionMode,
  type EffortLevel,
  type Template,
  type TemplateSaveRequest
} from '../../../../shared/schemas/template'
import {
  PARAM_PATTERN_INVALID_COPY,
  isRowComplete,
  placeholderCount,
  rowToRule,
  syncParamRows,
  toParamDraft,
  type ParamDraft
} from '../ParamRows/paramDrafts'
import { usedByRulesCopy } from '../../stores/rulesStore'

export type ModelChoice = 'default' | ModelAlias | 'custom'
export type PermissionChoice = 'default' | PermissionMode
/** `'default'` ⇒ no `--effort` flag at all — claude keeps its own default. */
export type EffortChoice = 'default' | EffortLevel

// The row drafts live in ParamRows/paramDrafts.ts (the shortcut form shares them); today's
// imports from here keep working.
export { placeholderCount, syncParamRows }
export type { ParamDraft }

export interface TemplateDraft {
  id: string | null
  name: string
  cwd: string
  modelChoice: ModelChoice
  customModel: string
  permissionChoice: PermissionChoice
  effortChoice: EffortChoice
  /** Workspaces — round-trips the template's scope through the draft UNCHANGED, so `toDraft` →
   *  `validateDraft` does not silently reset an existing scope to GLOBAL on every edit. */
  workspaceId: string | null
  /** The prompt a template launch (HTTP, phone, desktop) starts claude with. `''` (not null) is "no
   *  prompt": a textarea's value is always a string, and `validateDraft` is the ONE place that
   *  turns a blank one back into null. */
  initialPrompt: string
  /** One row per `$n` in the prompt, kept in step with it by `syncParamRows`. */
  params: ParamDraft[]
  /** Where the prompt comes from. Both drafts (`initialPrompt` + `params`, and
   *  `promptShortcutId`) stay in the form until Save; Save sends only the picked one, so flipping
   *  the choice never loses typed text. */
  promptSource: PromptSource
  /** The picked shortcut; null while nothing is picked (or the saved link is broken). */
  promptShortcutId: string | null
  /** Scripted sessions (ADR 0005): the two switches. Present (`true`) only while the switch is
   *  on, absent when off: the same one "off" form the template schema has, so Save copies them. */
  scripted?: true
  canSend?: true
}

export type ScriptedFlag = 'scripted' | 'canSend'

/** The draft with one scripted switch turned on (the key, `true`) or off (the key removed). */
export function withScriptedFlag(
  draft: TemplateDraft,
  flag: ScriptedFlag,
  on: boolean
): TemplateDraft {
  const next = { ...draft }
  if (on) next[flag] = true
  else delete next[flag]
  return next
}

export type PromptSource = 'inline' | 'shortcut'

export const PERMISSION_MODE_LABELS: Record<PermissionMode, string> = {
  acceptEdits: 'Accept edits',
  auto: 'Auto',
  bypassPermissions: 'Bypass permissions',
  manual: 'Manual',
  dontAsk: "Don't ask",
  plan: 'Plan'
}

export const EFFORT_LABELS: Record<EffortLevel, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max'
}

/** Programmatic API — the LAST-RESORT sentence for a prompt `InitialPromptSchema` refuses. The
 *  form checks the three shape rules it can name itself (leading `-`, `$*`, a `$n` gap), so what
 *  reaches this copy is a control character or the length cap — the two the sentence spells out.
 *  It is also what `prompt_invalid` from main maps to, where the path is all we get. */
const PROMPT_ERROR =
  'The prompt is 1–2000 characters, newlines allowed, no other control characters.'
const PARAMS_ERROR = 'Each $n in the prompt needs one parameter row.'

export const PICK_SHORTCUT_HINT = 'Pick a shortcut, or switch to New prompt.'

const ERROR_COPY: Record<string, string> = {
  prompt_shortcut_invalid: 'That shortcut no longer fits this template. Pick another one.',
  template_name_taken: 'A template with this name already exists.',
  template_not_found: 'This template no longer exists.',
  template_in_use: 'A rule uses this template. Change or delete that rule first.',
  prompt_invalid: PROMPT_ERROR,
  param_pattern_invalid: PARAM_PATTERN_INVALID_COPY,
  params_mismatch: PARAMS_ERROR,
  [STORE_WRITE_FAILED]: STORE_WRITE_FAILED_COPY
}
const FALLBACK_ERROR = 'Could not save the template.'
const FIELD_ERRORS: Record<string, string> = {
  name: 'Name must be 1–60 characters without control characters.',
  model: 'Model name must not contain spaces.',
  cwd: 'Pick a folder.',
  initialPrompt: PROMPT_ERROR,
  params: PARAMS_ERROR
}

function isAlias(model: string): model is ModelAlias {
  return (MODEL_ALIASES as readonly string[]).includes(model)
}

export function emptyDraft(): TemplateDraft {
  return {
    id: null,
    name: '',
    cwd: '',
    modelChoice: 'default',
    customModel: '',
    permissionChoice: 'default',
    effortChoice: 'default',
    workspaceId: null,
    initialPrompt: '',
    params: [],
    promptSource: 'inline',
    promptShortcutId: null
  }
}

/** The shortcuts the picker lists for a template in `workspaceId`. */
export function qualifyingShortcuts(
  shortcuts: readonly Shortcut[],
  workspaceId: string | null
): Shortcut[] {
  return shortcuts.filter((s) => qualifiesForTemplate(s, workspaceId).ok)
}

/** The picker's option label. */
export function shortcutOptionLabel(s: Pick<Shortcut, 'name' | 'alias'>): string {
  return `${s.name} · ${s.alias}`
}

/** The `rescopeDraft` rule (design.md): a workspace change drops the picked shortcut when it does
 *  not qualify for the new workspace. The inline prompt is not scoped, so it is kept. */
export function rescopeDraft(
  draft: TemplateDraft,
  workspaceId: string | null,
  shortcuts: readonly Shortcut[]
): TemplateDraft {
  const picked = shortcuts.find((s) => s.id === draft.promptShortcutId)
  const keep = picked !== undefined && qualifiesForTemplate(picked, workspaceId).ok
  return { ...draft, workspaceId, promptShortcutId: keep ? draft.promptShortcutId : null }
}

export function modelChoiceOf(model: string | null): { choice: ModelChoice; custom: string } {
  if (model === null) return { choice: 'default', custom: '' }
  if (isAlias(model)) return { choice: model, custom: '' }
  return { choice: 'custom', custom: model }
}

export function toDraft(template: Template, shortcuts: readonly Shortcut[] = []): TemplateDraft {
  const { choice, custom } = modelChoiceOf(template.model)
  return {
    id: template.id,
    name: template.name,
    cwd: template.cwd,
    modelChoice: choice,
    customModel: custom,
    permissionChoice: template.permissionMode ?? 'default',
    effortChoice: template.effort ?? 'default',
    workspaceId: template.workspaceId,
    initialPrompt: template.initialPrompt ?? '',
    // COPIED row by row, never aliased: the editor mutates these objects in place, and the
    // template they came from is the one the store (and the board) still renders.
    params: template.params.map(toParamDraft),
    // A linked template opens on Shortcut; a link that no longer resolves opens with nothing
    // picked (the form says so in a Callout).
    promptSource: template.promptShortcutId === null ? 'inline' : 'shortcut',
    promptShortcutId:
      template.promptShortcutId !== null &&
      resolveTemplatePrompt(template, shortcuts).kind === 'ready'
        ? template.promptShortcutId
        : null,
    ...(template.scripted === true ? { scripted: true as const } : {}),
    ...(template.canSend === true ? { canSend: true as const } : {})
  }
}

/** The prompt-shape rules the FORM checks itself, so the operator gets the reason instead of the
 *  schema's one-size sentence. (The gap message names the number, so it is built inline.) */
const PROMPT_SHAPE_ERROR = 'The prompt must not start with “-” and must not use $*.'

export type DraftValidation =
  | { ok: true; request: TemplateSaveRequest }
  | { ok: false; error: string }

type Failure = { ok: false; error: string }
const fail = (error: string): Failure => ({ ok: false, error })

function modelOf(draft: TemplateDraft): string | null {
  if (draft.modelChoice === 'default') return null
  return draft.modelChoice === 'custom' ? draft.customModel.trim() : draft.modelChoice
}

/** The shortcut source sends only the link: the typed prompt and rows stay in the form, unsent.
 *  `undefined` is also "nothing picked" for an inline draft. */
function pickedShortcut(
  draft: TemplateDraft,
  shortcuts: readonly Shortcut[]
): Shortcut | undefined {
  return draft.promptSource === 'shortcut'
    ? shortcuts.find((s) => s.id === draft.promptShortcutId)
    : undefined
}

// Programmatic API — a blank box is NO prompt (null), never an empty string the schema would
// refuse. Every prompt-shape rule the form can explain itself is checked here, before the
// rows: a leading `-` would reach claude as a flag, `$*` is an unconstrained rest with no rule
// to validate it against, and a GAP (`$1 $3`) is a dead end — the rows are drawn by COUNT, so
// the form would offer `$1`/`$2` for a prompt that says `$1`/`$3`, and the only refusal left
// would be the schema's continuity refine, whose issue path is `initialPrompt` (i.e. the
// length/control-character sentence, naming nothing). Say which number is missing instead.
function promptOf(draft: TemplateDraft): string | null {
  return draft.promptSource === 'shortcut' || draft.initialPrompt.trim().length === 0
    ? null
    : draft.initialPrompt
}

function promptShapeError(prompt: string): string | null {
  const scan = scanPlaceholders(prompt)
  if (prompt.startsWith('-') || scan.rest) return PROMPT_SHAPE_ERROR
  for (let n = 1; n <= scan.numbers.size; n++) {
    if (scan.numbers.has(n)) continue
    const highest = Math.max(...scan.numbers)
    return `The prompt uses $${highest} but not $${n}. Number the placeholders from $1 with no gaps.`
  }
  return null
}

/** One row's rule, or the reason it is not one. `n` is the placeholder number the operator sees. */
function rowRule(row: ParamDraft, n: number): { rule: ArgRule } | Failure {
  if (row.label.trim().length === 0) return fail(`Give parameter $${n} a label.`)
  if (!isRowComplete(row) || (!row.anyText && compileParamPattern(row.pattern) === null)) {
    return fail(`Parameter $${n}: the pattern does not compile.`)
  }
  const rule = rowToRule(row)
  if (
    !Number.isInteger(rule.maxLength) ||
    rule.maxLength < 1 ||
    rule.maxLength > TEMPLATE_PARAM_VALUE_MAX_LENGTH
  ) {
    return fail(`Parameter $${n}: max length must be 1–${TEMPLATE_PARAM_VALUE_MAX_LENGTH}.`)
  }
  return { rule }
}

/** One row per `$n`, read in prompt order so the error names the placeholder the operator sees.
 *  A missing row (the prompt grew before the form re-rendered) reads as an empty one. */
function rulesOf(prompt: string, rows: readonly ParamDraft[]): ArgRule[] | Failure {
  const params: ArgRule[] = []
  const count = placeholderCount(prompt)
  for (let i = 0; i < count; i++) {
    const row = rows[i] ?? { label: '', pattern: '', maxLength: '', anyText: false }
    const result = rowRule(row, i + 1)
    if ('ok' in result) return result
    params.push(result.rule)
  }
  return params
}

export function validateDraft(
  draft: TemplateDraft,
  shortcuts: readonly Shortcut[] = []
): DraftValidation {
  if (draft.name.trim().length === 0) return fail('Name is required.')
  if (draft.cwd.length === 0) return fail('Pick a folder.')
  if (draft.modelChoice === 'custom' && draft.customModel.trim().length === 0) {
    return fail('Type a model name, or pick one from the list.')
  }
  const picked = pickedShortcut(draft, shortcuts)
  if (
    draft.promptSource === 'shortcut' &&
    (picked === undefined || !qualifiesForTemplate(picked, draft.workspaceId).ok)
  ) {
    return fail(PICK_SHORTCUT_HINT)
  }
  const prompt = promptOf(draft)
  const shapeError = prompt === null ? null : promptShapeError(prompt)
  if (shapeError !== null) return fail(shapeError)
  const params = prompt === null ? [] : rulesOf(prompt, draft.params)
  if ('ok' in params) return params
  const candidate: TemplateSaveRequest = {
    ...(draft.id !== null ? { id: draft.id } : {}),
    name: draft.name,
    cwd: draft.cwd,
    model: modelOf(draft),
    permissionMode: draft.permissionChoice === 'default' ? null : draft.permissionChoice,
    effort: draft.effortChoice === 'default' ? null : draft.effortChoice,
    // Workspaces — round-tripped from the draft (toDraft copied it from the base template; a
    // NEW draft's is null, i.e. GLOBAL, via emptyDraft). main's save() has no partial-update
    // path, so this dialog must re-send the existing scope on every edit or lose it.
    workspaceId: draft.workspaceId,
    // Programmatic API — built above from the prompt and its rows. Same no-partial-update
    // reasoning as workspaceId: main's save() replaces the whole row, so these always ship.
    initialPrompt: prompt,
    params,
    promptShortcutId: picked === undefined ? null : picked.id,
    // Scripted sessions — a key only when its switch is on: absent is the one "off" form, and
    // main's save() replaces the whole row, so leaving a key out is what turns it off.
    ...(draft.scripted === true ? { scripted: true as const } : {}),
    ...(draft.canSend === true ? { canSend: true as const } : {})
  }
  const parsed = TemplateSaveSchema.safeParse(candidate)
  if (parsed.success) return { ok: true, request: parsed.data }
  const field = String(parsed.error.issues[0]?.path[0] ?? '')
  return fail(FIELD_ERRORS[field] ?? FALLBACK_ERROR)
}

/** Compares the NORMALIZED drafts, so whitespace-only edits do not count. */
export function isDraftDirty(
  draft: TemplateDraft,
  base: Template | null,
  shortcuts: readonly Shortcut[] = []
): boolean {
  return normalize(draft) !== normalize(base === null ? emptyDraft() : toDraft(base, shortcuts))
}
// Task 11 — workspaceId IS part of this comparison now: the scope select is a real control, so
// changing ONLY the scope must mark the draft dirty or the operator has no way to save the
// change they just made (Save stays disabled forever). Task 19 — the prompt and its rows are
// real controls for exactly the same reason; leave either out and editing ONLY the prompt
// leaves Save disabled forever.
function normalize(d: TemplateDraft): string {
  return JSON.stringify([
    d.id,
    d.name.trim(),
    d.cwd,
    d.modelChoice,
    d.customModel.trim(),
    d.permissionChoice,
    d.effortChoice,
    d.workspaceId,
    d.initialPrompt,
    d.params,
    d.promptSource,
    d.promptShortcutId,
    d.scripted === true,
    d.canSend === true
  ])
}

/** Electron wraps a thrown handler error as "Error invoking remote method '…': Error: <msg>";
 *  match the code as a substring rather than trusting the wrapper's format.
 *
 *  `ruleCount` is how many rules use the template (the caller counts them in the rules
 *  projection): main's `template_in_use` carries only the code. */
export function templateErrorMessage(err: unknown, ruleCount = 0): string {
  const text = err instanceof Error ? err.message : ''
  if (text.includes('template_in_use') && ruleCount > 0) return usedByRulesCopy(ruleCount)
  for (const [code, copy] of Object.entries(ERROR_COPY)) if (text.includes(code)) return copy
  return FALLBACK_ERROR
}

export function describeTemplateFlags(
  t: Pick<Template, 'model' | 'permissionMode' | 'effort'>
): string {
  const model = t.model ?? 'default model'
  const mode =
    t.permissionMode === null ? 'default permissions' : PERMISSION_MODE_LABELS[t.permissionMode]
  const effort = t.effort === null ? 'default effort' : `${EFFORT_LABELS[t.effort]} effort`
  return `${model} · ${mode} · ${effort}`
}

/** Select options, in claude --help order. */
export const PERMISSION_CHOICES: ReadonlyArray<{ value: PermissionChoice; label: string }> = [
  { value: 'default', label: 'Default (claude decides)' },
  ...PERMISSION_MODES.map((mode) => ({ value: mode, label: PERMISSION_MODE_LABELS[mode] }))
]
export const EFFORT_CHOICES: ReadonlyArray<{ value: EffortChoice; label: string }> = [
  { value: 'default', label: 'Default (claude decides)' },
  ...EFFORT_LEVELS.map((level) => ({ value: level, label: EFFORT_LABELS[level] }))
]
export const MODEL_CHOICES: ReadonlyArray<{ value: ModelChoice; label: string }> = [
  { value: 'default', label: 'Default (claude decides)' },
  ...MODEL_ALIASES.map((alias) => ({ value: alias, label: alias })),
  { value: 'custom', label: 'Custom' }
]
