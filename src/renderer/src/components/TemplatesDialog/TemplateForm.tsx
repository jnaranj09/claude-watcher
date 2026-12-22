// Session templates — the edit form. Keyed by the selected id in TemplatesDialog, so a
// selection change remounts it with a fresh draft (no effect-based syncing). The armed Delete and
// the error are the ManageDialog shell's state, so they reset on a selection change too.
import { useState, type FormEvent, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Template } from '../../../../shared/ipc/contract'
import {
  TEMPLATE_NAME_MAX_LENGTH,
  MODEL_NAME_MAX_LENGTH,
  INITIAL_PROMPT_MAX_LENGTH
} from '../../../../shared/schemas/template'
import { removeTemplate, saveTemplate } from '../../stores/templatesStore'
import { rulesLosingTemplate, rulesStore, rulesUsingTemplate } from '../../stores/rulesStore'
import { ManageDialog, useManageDialogContext } from '../ManageDialog/ManageDialog'
import { Select } from '../Select/Select'
import { Radio } from '../Radio/Radio'
import { Callout } from '../Callout/Callout'
import { Switch } from '../Switch/Switch'
import { SCRIPTED_TERMS } from '../../copy/terms'
import { resolveTemplatePrompt } from '../../../../shared/prompt/templatePrompt'
import { selectShortcuts, useShortcuts } from '../../stores/shortcutsStore'
import { WorkspaceLabel } from '../WorkspaceLabel/WorkspaceLabel'
import { selectWorkspaces, useWorkspaces } from '../../stores/workspacesStore'
import {
  MODEL_CHOICES,
  PERMISSION_CHOICES,
  EFFORT_CHOICES,
  emptyDraft,
  isDraftDirty,
  placeholderCount,
  qualifyingShortcuts,
  rescopeDraft,
  shortcutOptionLabel,
  syncParamRows,
  templateErrorMessage,
  toDraft,
  validateDraft,
  withScriptedFlag,
  type PromptSource,
  type ScriptedFlag,
  type TemplateDraft
} from './templateForm'
import { ANY_TEXT_WARNING, ParamRows } from '../ParamRows/ParamRows'
import { TextInput } from '../TextInput/TextInput'
import { TextArea } from '../TextArea/TextArea'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import styles from './TemplatesDialog.module.css'

/** The `Workspace` dropdown's stand-in for "no workspace". A word, not '': it becomes part of
 *  the option's testid. Cannot collide with a workspace id (uuids, or the literal `default`). */
const GLOBAL_SCOPE = 'global'

/** The picker's stand-in for "nothing picked": a word, it becomes part of an option's testid. */
const NO_SHORTCUT = 'none'

const SHORTCUT_HINT =
  "Listed: shortcuts that are global or in this template's workspace, have no $*, do not start with -, and have a label for every parameter. Edit them in Shortcuts."
const NO_SHORTCUT_HINT = `No shortcut fits this template. ${SHORTCUT_HINT}`
const BROKEN_LINK_COPY =
  'The shortcut this template used is gone or no longer fits. Pick another shortcut or write a new prompt.'

export interface TemplateFormProps {
  template: Template | null
  onSaved: (saved: Template) => void
  onRemoved: () => void
}

export function TemplateForm({ template, onSaved, onRemoved }: TemplateFormProps): JSX.Element {
  const { state, actions } = useManageDialogContext()
  const shortcuts = useShortcuts(selectShortcuts)
  const [draft, setDraft] = useState<TemplateDraft>(() =>
    template === null ? emptyDraft() : toDraft(template, shortcuts)
  )
  // A saved link that no longer resolves: judged once, when the form opens (it is keyed by the
  // selected template). The notice goes when the operator picks a shortcut or switches source.
  const [linkBroken] = useState(
    () => template !== null && resolveTemplatePrompt(template, shortcuts).kind === 'broken'
  )
  const [busy, setBusy] = useState(false)
  // Workspaces (Task 11) — the scope select's options. useShallow: selectWorkspaces returns array.
  const workspaces = useWorkspaces(useShallow(selectWorkspaces))

  const validation = validateDraft(draft, shortcuts)
  const dirty = isDraftDirty(draft, template, shortcuts)
  const fitting = qualifyingShortcuts(shortcuts, draft.workspaceId)
  const picked = fitting.find((s) => s.id === draft.promptShortcutId)
  const canSave = validation.ok && dirty && !busy
  const patch = (p: Partial<TemplateDraft>): void => {
    setDraft((d) => ({ ...d, ...p }))
    actions.setError(null)
  }
  const setFlag = (flag: ScriptedFlag, on: boolean): void => {
    setDraft((d) => withScriptedFlag(d, flag, on))
    actions.setError(null)
  }

  // Action feedback (spec 2026-09-29 §2.5) — one native picker at a time; a failure says so in the
  // dialog's error toast (it was a console line only).
  const browse = useAsyncAction(async (): Promise<void> => {
    try {
      const cwd = await window.launch.pickDirectory()
      if (cwd !== null) patch({ cwd })
    } catch {
      console.warn('[claude-watcher][templates] code=pick_directory_failed')
      actions.setError('Could not open the folder picker.')
    }
  })

  async function submit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault()
    if (!validation.ok || !dirty) return
    const request = validation.request
    setBusy(true)
    try {
      onSaved(await saveTemplate(request))
    } catch (err) {
      // §1.4 — a refused scope change (`template_in_use`) counts the rules the NEW scope would
      // hide the template from; they are the ones the operator has to change.
      const losing =
        template === null
          ? 0
          : rulesLosingTemplate(rulesStore.getState().rules, template.id, request.workspaceId)
      actions.setError(templateErrorMessage(err, losing))
    } finally {
      setBusy(false)
    }
  }

  /** The second press of Delete — ManageDialog.Delete owns the first (arm). A refusal (a rule uses
   *  this template, T-17) is the dialog's error toast. */
  async function remove(): Promise<void> {
    if (template === null) return
    setBusy(true)
    try {
      await removeTemplate(template.id)
      setBusy(false)
      onRemoved()
    } catch (err) {
      setBusy(false)
      actions.setError(
        templateErrorMessage(err, rulesUsingTemplate(rulesStore.getState().rules, template.id))
      )
    }
  }

  return (
    <ManageDialog.Form onSubmit={(e) => void submit(e)}>
      <ManageDialog.Label htmlFor="template-name">Name</ManageDialog.Label>
      <TextInput
        id="template-name"
        testId="template-name"
        maxLength={TEMPLATE_NAME_MAX_LENGTH}
        value={draft.name}
        onChange={(name) => patch({ name })}
      />

      <ManageDialog.Label>Folder</ManageDialog.Label>
      <div className={styles.folderRow}>
        <span className={styles.path} data-testid="template-cwd">
          {draft.cwd.length > 0 ? draft.cwd : 'No folder yet'}
        </span>
        <ManageDialog.GhostButton
          testId="template-browse"
          busy={browse.busy}
          onClick={() => void browse.run()}
        >
          Browse…
        </ManageDialog.GhostButton>
      </div>

      {/* A <span> (Label without htmlFor), not a <label for>: the control is a button-and-listbox,
          which `for` cannot address. `ariaLabel` on the Select carries the name instead. */}
      <ManageDialog.Label>Model</ManageDialog.Label>
      <div className={styles.modelRow}>
        <Select
          value={draft.modelChoice}
          options={MODEL_CHOICES}
          onChange={(modelChoice) => patch({ modelChoice })}
          ariaLabel="Model"
          testId="template-model"
        />
        {draft.modelChoice === 'custom' && (
          <TextInput
            testId="template-model-custom"
            ariaLabel="Model name"
            placeholder="claude-…"
            maxLength={MODEL_NAME_MAX_LENGTH}
            value={draft.customModel}
            onChange={(customModel) => patch({ customModel })}
          />
        )}
      </div>

      <ManageDialog.Label>Permission mode</ManageDialog.Label>
      <Select
        value={draft.permissionChoice}
        options={PERMISSION_CHOICES}
        onChange={(permissionChoice) => patch({ permissionChoice })}
        ariaLabel="Permission mode"
        testId="template-permission"
      />

      <ManageDialog.Label>Thinking effort</ManageDialog.Label>
      <Select
        value={draft.effortChoice}
        options={EFFORT_CHOICES}
        onChange={(effortChoice) => patch({ effortChoice })}
        ariaLabel="Thinking effort"
        testId="template-effort"
      />

      <ManageDialog.Label>Workspace</ManageDialog.Label>
      {/* `'global'` ⇄ null. The sentinel is a WORD, not '': it ends up in the option's testid,
          and `template-scope-option-` with nothing after it is not a name anyone can read. A
          workspace id can never collide with it — ids are uuids or `default`. A NEW row defaults
          to Global (emptyDraft), never the active workspace: the non-surprising default,
          matching every template that predates scoping. */}
      <Select
        value={draft.workspaceId ?? GLOBAL_SCOPE}
        options={[
          {
            value: GLOBAL_SCOPE,
            label: 'Global',
            display: <WorkspaceLabel name="Global" tone="global" />
          },
          ...workspaces.map((w) => ({
            value: w.id,
            label: w.name,
            display: <WorkspaceLabel name={w.name} tone={w.color} />
          }))
        ]}
        onChange={(next) => {
          setDraft((d) => rescopeDraft(d, next === GLOBAL_SCOPE ? null : next, shortcuts))
          actions.setError(null)
        }}
        ariaLabel="Workspace"
        testId="template-scope"
      />

      {/* The prompt a template launch (HTTP, phone, desktop) starts claude with. A template
          WITHOUT one still launches from the board and the phone (with no prompt); only the HTTP
          create refuses it (`template_has_no_prompt`). Each `$n` the
          prompt uses grows its own row below, and the rows follow the prompt on every keystroke
          (syncParamRows), so a placeholder can never be left without a rule. */}
      <ManageDialog.Label>Initial prompt</ManageDialog.Label>
      <div className={styles.sourceRow} role="radiogroup" aria-label="Prompt source">
        {(
          [
            ['inline', 'New prompt'],
            ['shortcut', 'Shortcut']
          ] as const satisfies ReadonlyArray<readonly [PromptSource, string]>
        ).map(([source, label]) => (
          <label key={source} className={styles.sourceOption}>
            <Radio
              name="template-prompt-source"
              value={source}
              ariaLabel={label}
              testId={`template-source-${source}`}
              checked={draft.promptSource === source}
              onChange={() => patch({ promptSource: source })}
            />
            {label}
          </label>
        ))}
      </div>
      {draft.promptSource === 'inline' ? (
        <>
          <TextArea
            id="template-prompt"
            testId="template-prompt"
            ariaLabel="Initial prompt"
            placeholder="Work on ticket $1. Read it first, then plan."
            maxLength={INITIAL_PROMPT_MAX_LENGTH}
            value={draft.initialPrompt}
            onChange={(initialPrompt) =>
              patch({
                initialPrompt,
                params: syncParamRows(draft.params, placeholderCount(initialPrompt))
              })
            }
          />
          {draft.params.length > 0 && (
            <>
              <ManageDialog.Label>Parameters</ManageDialog.Label>
              <ParamRows
                rows={draft.params}
                onChange={(params) => patch({ params })}
                testIdPrefix="template"
              />
              {/* The placeholder above shows `^…$` because that is how a pattern reads; the app
                  anchors it either way (compileParamPattern), and an already-anchored pattern
                  still compiles. */}
              <ManageDialog.Hint testId="template-params-hint">
                Each value must match its pattern (whole value) and stay under its max length.
              </ManageDialog.Hint>
            </>
          )}
        </>
      ) : (
        <>
          {linkBroken && picked === undefined && (
            <Callout tone="danger" title={BROKEN_LINK_COPY} testId="template-link-broken" />
          )}
          {fitting.length > 0 && (
            <Select
              value={picked?.id ?? NO_SHORTCUT}
              options={[
                ...(picked === undefined ? [{ value: NO_SHORTCUT, label: 'Pick a shortcut' }] : []),
                ...fitting.map((s) => ({ value: s.id, label: shortcutOptionLabel(s) }))
              ]}
              onChange={(next) => patch({ promptShortcutId: next === NO_SHORTCUT ? null : next })}
              ariaLabel="Shortcut"
              testId="template-shortcut"
            />
          )}
          {picked !== undefined && (
            <div className={styles.preview} data-testid="template-shortcut-preview">
              <p className={styles.previewText} data-testid="template-shortcut-text">
                {picked.text}
              </p>
              {picked.params.map((rule, i) => (
                <p key={i} className={styles.previewParam}>
                  ${i + 1} {rule.label}
                  {rule.pattern === null ? ' · Any text' : ''}
                </p>
              ))}
              {picked.params.some((rule) => rule.pattern === null) && (
                <ManageDialog.Hint testId="template-shortcut-any-hint">
                  {ANY_TEXT_WARNING}
                </ManageDialog.Hint>
              )}
            </div>
          )}
          <ManageDialog.Hint testId="template-shortcut-hint">
            {fitting.length > 0 ? SHORTCUT_HINT : NO_SHORTCUT_HINT}
          </ManageDialog.Hint>
        </>
      )}

      {/* Scripted sessions (ADR 0005): two switches, each with its hint, both off on a new
          template. The draft holds a key only while its switch is on, and Save copies it. */}
      <span className={styles.switchRow}>
        <Switch
          id="template-scripted"
          testId="template-scripted"
          checked={draft.scripted === true}
          onChange={(on) => setFlag('scripted', on)}
        />
        <label className={styles.switchLabel} htmlFor="template-scripted">
          {SCRIPTED_TERMS.scripted}
        </label>
      </span>
      <ManageDialog.Hint testId="template-scripted-hint">
        {SCRIPTED_TERMS.scriptedHint}
      </ManageDialog.Hint>
      <span className={styles.switchRow}>
        <Switch
          id="template-can-send"
          testId="template-can-send"
          checked={draft.canSend === true}
          onChange={(on) => setFlag('canSend', on)}
        />
        <label className={styles.switchLabel} htmlFor="template-can-send">
          {SCRIPTED_TERMS.canSend}
        </label>
      </span>
      <ManageDialog.Hint testId="template-can-send-hint">
        {SCRIPTED_TERMS.canSendHint}
      </ManageDialog.Hint>

      {/* Why Save is disabled, once the operator has actually edited something. Muted hint —
          NOT role=alert: the `template-error` line below stays reserved for IPC failures. */}
      {dirty && !validation.ok && state.error === null && (
        <ManageDialog.Hint testId="template-hint">{validation.error}</ManageDialog.Hint>
      )}

      <ManageDialog.Footer>
        {template !== null && (
          <ManageDialog.Delete
            testId="template-delete"
            disabled={busy}
            onConfirm={() => void remove()}
          />
        )}
        <ManageDialog.Save testId="template-save" disabled={!canSave} />
      </ManageDialog.Footer>
    </ManageDialog.Form>
  )
}
