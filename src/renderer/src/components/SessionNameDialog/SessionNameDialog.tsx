// Session-naming — the session NAME dialog.
//
// Rendered when `boardStore.sessionNamePrompt` is non-null: the operator picked a directory and
// must name the session before anything spawns. Before submit NOTHING has been launched, so
// cancelling is a complete no-op (no PTY, no card, no view change). After submit the prompt stays
// open and `busy` until main answers (action feedback, spec 2026-09-29 §2.2); a Cancel then hands
// the result to the caller's late-result path (lib/namePromptFlow.ts).
//
// DELIBERATELY GENERIC (rename reuses this component unchanged): it takes an initial value plus
// `onSubmit`/`onCancel` and knows NOTHING about launching, IPC, or the store. The caller owns what
// submitting means. F8: an optional `prompt` part (a template's initial prompt, already resolved by
// the caller) adds the preview, one value field per parameter and Skip prompt; `onSubmit` then also
// gets the start choice (`run` with the values, or `skip`). With no `prompt`, `onSubmit(name)` as
// before (parts in SessionNamePrompt.tsx; spec 2026-12-14 "Renderer: desktop launch"). `title`/`confirmLabel`/`hint` are overridable so rename
// can read "Rename session" / "Rename" without forking the component.
//
// Design: mirrors StopConfirm.tsx (UX-DR14 / DESIGN.md Dialogs) — centered overlay over
// `--scrim`, `bg-surface-raised` panel, `role="dialog"` + `aria-modal="true"`, focus-on-mount via
// useEffect. TWO deliberate differences from StopConfirm:
//   - The DEFAULT-FOCUSED control is the INPUT, not Cancel, and its text is SELECTED on mount so
//     typing replaces the prefill. StopConfirm default-focuses Cancel because its primary action
//     is destructive; naming is not, so a reflexive Enter should create.
//   - Submit is DISABLED while the trimmed value is empty — a blank name never reaches the IPC
//     seam (main's SessionNameSchema would reject it anyway; this is the earlier of the two gates).
//
// Enter submits via the native <form> submit. Esc is handled by App.tsx's global keydown chain,
// matching how StopConfirm/QuitGuard cancel (see App.tsx Esc disambiguation).
//
// NEVER logs the typed name or the cwd — both are operator content (zod-boundaries.md).
import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react'
import { SESSION_NAME_MAX_LENGTH, type LaunchPromptChoice } from '../../../../shared/schemas/launch'
import type { ArgRule } from '../../../../shared/schemas/argRule'
import { Button } from '../Button/Button'
import { TextInput } from '../TextInput/TextInput'
import { Callout } from '../Callout/Callout'
import styles from './SessionNameDialog.module.css'
import { leavingProps, useLeaving } from '../Presence/leaving'
import { dialogToastKey, toast, toastStore } from '../../stores/toastStore'
import { PromptBlock, PromptButtons } from './SessionNamePrompt'
import { usePromptValues } from './usePromptValues'

/** The refusal's toast key (spec 2026-10-26 dialog toasts): one toast, replaced by the next. */
const ERROR_TOAST_KEY = dialogToastKey('session-name')

/** F8 — a template's resolved prompt: `ready` asks for its values, `broken` offers Skip prompt
 *  only. Absent = no prompt (today's dialog). */
export type SessionNameDialogPrompt =
  | { kind: 'ready'; text: string; params: ArgRule[] }
  | { kind: 'broken' }

export interface SessionNameDialogProps {
  /** The value the input starts at (the cwd basename on create; the current name on rename). */
  initialName: string
  /** Submit handler. Receives the TRIMMED name and is only ever called with a non-empty string.
   *  With a `prompt`, also the start choice; with none, the name alone (the caller treats a
   *  missing choice as `skip`). */
  onSubmit: (name: string, choice?: LaunchPromptChoice) => void
  /** Cancel handler (Cancel button; App.tsx routes Esc here too). */
  onCancel: () => void
  /** Secondary line under the title — the picked directory on create. Omitted → not rendered. */
  hint?: string
  /** One line under the field: the rename dialog says when the name reaches claude. Omitted →
   *  not rendered. */
  helper?: string
  /** Dialog title. Defaults to the create-time wording. */
  title?: string
  /** Primary button label. Defaults to the create-time wording. */
  confirmLabel?: string
  /** Action feedback (spec 2026-09-29 §2.2): the caller's launch/rename is in flight. The confirm
   *  is busy and reads `busyLabel`; Enter does nothing; Cancel stays live (the caller's late-result
   *  path takes over). */
  busy?: boolean
  /** The confirm's label while busy (`Starting…` / `Renaming…`). */
  busyLabel?: string
  /** F8 — the template's prompt part. Absent → today's dialog. */
  prompt?: SessionNameDialogPrompt | undefined
  /** F8 — which start button `busy` applies to: Create (`run`, the default) or Skip prompt. */
  busyAction?: 'run' | 'skip' | null | undefined
  /** The caller's mapped refusal copy — never a thrown message. Shown as an error TOAST, not in
   *  the dialog. The caller nulls it on every attempt (busy) and every edit, so each refusal is a
   *  null → text change and shows again even when the text repeats. */
  error?: string | null
  /** Called on every edit, so the caller clears `error` (R26: editing clears the error, which
   *  fades its toast). */
  onEdit?: () => void
}

export function SessionNameDialog({
  initialName,
  onSubmit,
  onCancel,
  hint,
  helper,
  title = 'Name this session',
  confirmLabel = 'Create',
  busy = false,
  busyLabel,
  prompt,
  busyAction,
  error = null,
  onEdit
}: SessionNameDialogProps): JSX.Element {
  const values = usePromptValues(prompt)
  const inputRef = useRef<HTMLInputElement | null>(null)
  // Overlay motion (spec 2026-10-04 §6): leaving = playing its exit inside <Presence>.
  const leaving = useLeaving()
  const [value, setValue] = useState(initialName)

  // Focus the input AND select its text on mount, so typing replaces the prefill instead of
  // appending to it (the prefill is a suggestion, not a prefix). Runs once — a re-render must
  // not steal the caret back mid-typing.
  useEffect(() => {
    const input = inputRef.current
    if (input === null) return
    input.focus()
    input.select()
  }, [])

  // The refusal is a toast keyed to this prompt. It fades when the error clears, when the prompt's
  // exit starts (a pointer close keeps it mounted, `data-leaving`) and when it unmounts. A
  // refusal that lands after the prompt closed is pushed by the caller (namePromptFlow), unkeyed.
  useEffect(() => {
    if (error === null) toastStore.getState().dismissKey(ERROR_TOAST_KEY, 'error')
    else toast.error(error, { key: ERROR_TOAST_KEY })
  }, [error])
  useEffect(() => {
    if (leaving) toastStore.getState().dismissKey(ERROR_TOAST_KEY, 'error')
  }, [leaving])
  useEffect(() => () => toastStore.getState().dismissKey(ERROR_TOAST_KEY, 'error'), [])

  // The submitted value is always the TRIMMED one, so what the operator sees on the card matches
  // what main stores (SessionNameSchema trims before its length checks).
  const trimmed = value.trim()
  // Mirror BOTH of main's bounds, not just emptiness. The `maxLength` attribute below constrains
  // only what the operator TYPES — it does NOT truncate a programmatically-set value, so an
  // over-long PREFILL (a directory whose basename exceeds the cap) would otherwise sail past this
  // gate, be rejected by main's SessionNameSchema, and fail silently after the modal had closed.
  const tooLong = trimmed.length > SESSION_NAME_MAX_LENGTH
  const canSubmit = trimmed.length > 0 && !tooLong

  function handleSubmit(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault()
    // Guard the Enter path too: a <form> submits on Enter regardless of the button's disabled
    // state in some browsers, so the emptiness check lives here as well as on the button.
    if (!canSubmit || busy) return
    if (prompt === undefined) onSubmit(trimmed)
    else if (prompt.kind === 'broken') onSubmit(trimmed, { kind: 'skip' })
    // Create is greyed (aria-disabled), not native-disabled, so Enter lands here: refuse, and
    // show the hint (every value field dirty).
    else if (values.args === null) values.markDirty()
    else onSubmit(trimmed, { kind: 'run', args: values.args })
  }

  // The ONE inline line: an over-long prefill (typing is capped, so only a prefill gets there).
  // The caller's refusal is a toast, not this line.
  const errorText = tooLong
    ? `Too long — ${trimmed.length}/${SESSION_NAME_MAX_LENGTH} characters.`
    : null

  return (
    <div
      className={styles.overlay}
      data-motion="dialog"
      {...leavingProps(leaving)}
      data-testid="session-name-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <form
        className={styles.panel}
        data-toast-anchor=""
        data-testid="session-name-panel"
        onSubmit={handleSubmit}
      >
        <div className={styles.header}>
          <span className={styles.title} data-testid="session-name-title">
            {title}
          </span>
        </div>

        {hint !== undefined && (
          <p className={styles.body} data-testid="session-name-hint">
            {hint}
          </p>
        )}

        <TextInput
          inputRef={inputRef}
          testId="session-name-input"
          // Its OWN accessible name — not the dialog title, which is already announced by the
          // dialog container's aria-label.
          ariaLabel="Session name"
          invalid={tooLong}
          value={value}
          maxLength={SESSION_NAME_MAX_LENGTH}
          onChange={(next) => {
            setValue(next)
            onEdit?.()
          }}
        />

        {helper !== undefined && (
          <p className={styles.helper} data-testid="session-name-helper">
            {helper}
          </p>
        )}

        {/* The over-long case is only reachable via an over-long PREFILL (typing is capped by
            maxLength); without it the Create button would sit disabled with no stated reason. */}
        {errorText !== null && (
          <Callout tone="danger" title={errorText} testId="session-name-error" />
        )}

        {prompt !== undefined && <PromptBlock prompt={prompt} values={values} />}

        <div className={styles.actions} data-toast-clearance="">
          <Button variant="secondary" testId="session-name-cancel" onClick={onCancel}>
            Cancel
          </Button>
          {prompt === undefined ? (
            // `submit`: Enter in the field creates through the native <form>. Disabled while the
            // trimmed name is empty or too long — a blank name never reaches the IPC seam.
            <Button
              variant="primary"
              type="submit"
              testId="session-name-confirm"
              disabled={!canSubmit}
              busy={busy}
            >
              {busy && busyLabel !== undefined ? busyLabel : confirmLabel}
            </Button>
          ) : (
            <PromptButtons
              broken={prompt.kind === 'broken'}
              canSubmit={canSubmit}
              canRun={values.args !== null}
              busy={busy ? (busyAction ?? 'run') : null}
              busyLabel={busyLabel}
              confirmLabel={confirmLabel}
              onSkip={() => {
                if (canSubmit && !busy) onSubmit(trimmed, { kind: 'skip' })
              }}
            />
          )}
        </div>
      </form>
    </div>
  )
}
