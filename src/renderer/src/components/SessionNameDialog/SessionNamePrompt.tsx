// F8 — the template prompt's parts of the name dialog (spec 2026-12-14 "Renderer: desktop launch",
// Machine 2). The renderer checks the values for the hint and the greyed Create only; main
// resolves and checks again at submit (a refusal comes back as the dialog's toast).
//
// NEVER logs a value or the prompt text: both are operator content.
import { useId, type JSX } from 'react'
import { PROMPT_TERMS } from '../../../../shared/copy/promptTerms'
import { Button } from '../Button/Button'
import { Callout } from '../Callout/Callout'
import { ManageDialog } from '../ManageDialog/ManageDialog'
import { TextInput } from '../TextInput/TextInput'
import type { SessionNameDialogPrompt } from '../../lib/sessionNameDialogPrompt'
import styles from './SessionNameDialog.module.css'
import type { PromptValues } from './usePromptValues'

/** Ready: the preview, one field per parameter labelled `$n <label>`, the hint once dirty.
 *  Broken: the danger Callout. */
export function PromptBlock({
  prompt,
  values
}: {
  prompt: SessionNameDialogPrompt
  values: PromptValues
}): JSX.Element {
  const idBase = useId()
  if (prompt.kind === 'broken') {
    return (
      <Callout
        tone="danger"
        title={PROMPT_TERMS.brokenDesktop}
        testId="session-name-prompt-broken"
      />
    )
  }
  return (
    <>
      <div className={styles.divider} role="separator" />
      <div className={styles.prompt}>
        <ManageDialog.Label>{PROMPT_TERMS.initialPrompt}</ManageDialog.Label>
        <p className={styles.preview} data-testid="session-name-prompt-preview">
          {prompt.text}
        </p>
        {prompt.params.map((rule, i) => {
          const id = `${idBase}-arg-${i}`
          return (
            <div key={i} className={styles.field}>
              <ManageDialog.Label htmlFor={id}>
                ${i + 1} {rule.label}
              </ManageDialog.Label>
              <TextInput
                id={id}
                testId={`session-name-arg-${i}`}
                value={values.values[i] ?? ''}
                maxLength={rule.maxLength}
                onChange={(next) => values.setValue(i, next)}
              />
            </div>
          )
        })}
        {values.problem !== null && (
          <ManageDialog.Hint testId="session-name-prompt-hint">{values.problem}</ManageDialog.Hint>
        )}
      </div>
    </>
  )
}

/** Ready: Skip prompt (secondary, a plain button) | Create (primary, the form's only submit,
 *  greyed with `aria-disabled` while the values are refused, so Enter still reaches the submit
 *  handler). Broken: Skip prompt alone, primary and the submit. The pressed button is busy and
 *  reads `busyLabel`; the other is disabled. */
export function PromptButtons({
  broken,
  canSubmit,
  canRun,
  busy,
  busyLabel,
  confirmLabel,
  onSkip
}: {
  broken: boolean
  canSubmit: boolean
  canRun: boolean
  busy: 'run' | 'skip' | null
  busyLabel: string | undefined
  confirmLabel: string
  onSkip: () => void
}): JSX.Element {
  const label = (action: 'run' | 'skip', idle: string): string =>
    busy === action && busyLabel !== undefined ? busyLabel : idle
  if (broken) {
    return (
      <Button
        variant="primary"
        type="submit"
        testId="session-name-skip"
        disabled={!canSubmit}
        busy={busy !== null}
      >
        {busy !== null && busyLabel !== undefined ? busyLabel : PROMPT_TERMS.skipPrompt}
      </Button>
    )
  }
  return (
    <>
      <Button
        variant="secondary"
        testId="session-name-skip"
        disabled={!canSubmit || busy === 'run'}
        busy={busy === 'skip'}
        onClick={onSkip}
      >
        {label('skip', PROMPT_TERMS.skipPrompt)}
      </Button>
      <Button
        variant="primary"
        type="submit"
        testId="session-name-confirm"
        disabled={!canSubmit || busy === 'skip'}
        busy={busy === 'run'}
        aria-disabled={canRun ? undefined : true}
      >
        {label('run', confirmLabel)}
      </Button>
    </>
  )
}
