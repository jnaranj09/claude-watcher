// Phrase shortcuts — the right column's form (spec 2026-09-29 §4). It replaced the editor card
// that sat above a table: every sibling Manage dialog is `rail | form`, and Shortcuts was the one
// exception. Keyed by the row it edits (`key={id ?? 'new'}`), so it owns its draft and a row
// switch starts clean — no Cancel: picking another row or closing drops the draft, as in the
// sibling dialogs.
import { useRef, useState, type FormEvent, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Shortcut } from '../../../../shared/ipc/contract'
import {
  SHORTCUT_ALIAS_MAX_LENGTH,
  SHORTCUT_TEXT_MAX_LENGTH
} from '../../../../shared/schemas/shortcut'
import { selectWorkspaces, useWorkspaces } from '../../stores/workspacesStore'
import { saveShortcut, removeShortcut } from '../../stores/shortcutsStore'
import { ShortcutParams } from './ShortcutParams'
import { ManageDialog, useManageDialogContext } from '../ManageDialog/ManageDialog'
import {
  emptyDraft,
  toDraft,
  draftToSaveRequest,
  isDraftDirty,
  shortcutDraftProblem,
  shortcutErrorCode,
  syncShortcutRows,
  SHORTCUT_DELETE_ERROR_COPY,
  SHORTCUT_ERROR_COPY,
  type ShortcutDraft
} from './shortcutForm'
import { Select } from '../Select/Select'
import { WorkspaceLabel } from '../WorkspaceLabel/WorkspaceLabel'
import { TextInput } from '../TextInput/TextInput'
import { TextArea } from '../TextArea/TextArea'
import { Button } from '../Button/Button'
import { PlaceholderHelp } from './PlaceholderHelp'
import { PhraseEditor } from './PhraseEditor'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import styles from './ShortcutsDialog.module.css'

/** The `Workspace` dropdown's stand-in for "no workspace" — a word, not '', because it becomes
 *  part of the option's testid. Cannot collide with a workspace id. */
const GLOBAL_SCOPE = 'global'

export interface ShortcutFormProps {
  /** null for the New form. */
  shortcut: Shortcut | null
  /** After main saved it. The dialog selects the saved row and moves the filter if needed. */
  onSaved: (saved: Shortcut) => void
}

export function ShortcutForm({ shortcut, onSaved }: ShortcutFormProps): JSX.Element {
  const workspaces = useWorkspaces(useShallow(selectWorkspaces))
  const { state, actions } = useManageDialogContext()
  const [draft, setDraft] = useState<ShortcutDraft>(() =>
    shortcut === null ? emptyDraft() : toDraft(shortcut)
  )
  // The phrase editor: the Phrase field full size over the whole panel. Closing it puts focus back
  // on the button that opened it.
  const [editorOpen, setEditorOpen] = useState(false)
  const expandRef = useRef<HTMLButtonElement | null>(null)
  const result = draftToSaveRequest(draft)
  const dirty = isDraftDirty(draft, shortcut)
  // R26 — why Save is greyed, once the operator has edited something. A muted hint, NOT the
  // error toast (reserved for main's refusals).
  const problem = dirty && !result.ok && state.error === null ? shortcutDraftProblem(draft) : null

  // R26 — editing a field clears the error (its toast fades).
  function change(next: ShortcutDraft): void {
    setDraft(next)
    actions.setError(null)
  }

  // The rows follow the text's `$n` (typed rows are kept, extras trimmed).
  function changeText(text: string): void {
    change({ ...draft, text, params: syncShortcutRows(draft.params, text) })
  }

  // Action feedback (spec 2026-09-29 §2.5) — one save and one delete in flight at a time: a double
  // Enter used to save twice. A refusal renders code-mapped copy, never the error object.
  const save = useAsyncAction(async (req: Parameters<typeof saveShortcut>[0]): Promise<void> => {
    try {
      onSaved(await saveShortcut(req))
    } catch (err) {
      actions.setError(SHORTCUT_ERROR_COPY[shortcutErrorCode(err)])
    }
  })
  // R26 — a refused delete keeps the form open and says so.
  const remove = useAsyncAction(async (): Promise<void> => {
    if (shortcut === null) return
    try {
      await removeShortcut(shortcut.id)
      actions.select(null)
      actions.showSuccess('Shortcut deleted.')
    } catch (err) {
      actions.setError(SHORTCUT_DELETE_ERROR_COPY[shortcutErrorCode(err)])
    }
  })

  function submit(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault()
    if (!result.ok || !dirty) return
    void save.run(result.req)
  }

  return (
    <ManageDialog.Form testId="shortcut-form" onSubmit={submit}>
      <ManageDialog.Label htmlFor="shortcut-name">Name</ManageDialog.Label>
      <TextInput
        id="shortcut-name"
        testId="shortcut-name-input"
        placeholder="approve"
        value={draft.name}
        onChange={(name) => change({ ...draft, name })}
      />

      <ManageDialog.Label htmlFor="shortcut-alias">Alias</ManageDialog.Label>
      <TextInput
        id="shortcut-alias"
        testId="shortcut-alias-input"
        placeholder="ht"
        maxLength={SHORTCUT_ALIAS_MAX_LENGTH}
        value={draft.alias}
        onChange={(alias) => change({ ...draft, alias })}
      />
      <span className={styles.fieldHelp}>The word you type first in the box.</span>

      <div className={styles.phraseLabelRow}>
        <ManageDialog.Label htmlFor="shortcut-text">Phrase</ManageDialog.Label>
        <Button
          variant="secondary"
          size="xs"
          icon="round"
          testId="shortcut-text-expand"
          aria-label="Open phrase editor"
          title="Open phrase editor"
          buttonRef={expandRef}
          onClick={() => setEditorOpen(true)}
        >
          ⤢
        </Button>
      </div>
      <TextArea
        id="shortcut-text"
        testId="shortcut-text-input"
        placeholder="I explicitly approve this plan"
        maxLength={SHORTCUT_TEXT_MAX_LENGTH}
        rows={3}
        value={draft.text}
        onChange={changeText}
      />
      <span className={styles.fieldHelp}>Typed into the session, never sent.</span>
      <PlaceholderHelp testId="shortcut-placeholders" />
      {editorOpen && (
        <PhraseEditor
          value={draft.text}
          onChange={changeText}
          onClose={() => {
            setEditorOpen(false)
            expandRef.current?.focus()
          }}
        />
      )}

      <ShortcutParams
        shortcut={shortcut}
        rows={draft.params}
        onChange={(params) => change({ ...draft, params })}
      />

      {/* A <span> label: the Select is a button-and-listbox, which `for` cannot address. */}
      <ManageDialog.Label>Workspace</ManageDialog.Label>
      {/* A NEW row defaults to Global (emptyDraft), never the active workspace. */}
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
        onChange={(next) => change({ ...draft, workspaceId: next === GLOBAL_SCOPE ? null : next })}
        ariaLabel="Workspace"
        testId="shortcut-scope"
      />

      {problem !== null && <ManageDialog.Hint testId="shortcut-hint">{problem}</ManageDialog.Hint>}

      <ManageDialog.Footer>
        {shortcut !== null && (
          <ManageDialog.Delete
            testId="shortcut-delete"
            busy={remove.busy}
            onConfirm={() => void remove.run()}
          />
        )}
        <ManageDialog.Save
          testId="shortcut-save"
          disabled={!result.ok || !dirty}
          busy={save.busy}
        />
      </ManageDialog.Footer>
    </ManageDialog.Form>
  )
}
