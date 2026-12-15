// Parameter rows shared by the template form and the shortcut form: `$n`, Label, Pattern, Max
// length and an Any text switch. The rows are positional (row i is `$${i + 1}`), so a row is
// replaced in place, never reordered. The parent owns the draft and keeps the row count in step
// with the text (`syncParamRows`).
import { Fragment, type JSX } from 'react'
import {
  TEMPLATE_PARAM_LABEL_MAX_LENGTH,
  TEMPLATE_PARAM_PATTERN_MAX_LENGTH
} from '../../../../shared/schemas/template'
import { ManageDialog } from '../ManageDialog/ManageDialog'
import { Switch } from '../Switch/Switch'
import { TextInput } from '../TextInput/TextInput'
import type { ParamDraft } from './paramDrafts'
import styles from './ParamRows.module.css'

export const ANY_TEXT_WARNING =
  'Any text lets an API caller or the paired phone write this part of the prompt.'

export interface ParamRowsProps {
  rows: ParamDraft[]
  onChange: (next: ParamDraft[]) => void
  /** Test ids keep the template form's `template-param-*` names; the shortcut form uses
   *  `shortcut-param-*`. */
  testIdPrefix: 'template' | 'shortcut'
}

export function ParamRows({ rows, onChange, testIdPrefix }: ParamRowsProps): JSX.Element {
  const patch = (i: number, p: Partial<ParamDraft>): void =>
    onChange(rows.map((row, j) => (j === i ? { ...row, ...p } : row)))
  return (
    <>
      {rows.map((row, i) => {
        const n = i + 1
        return (
          // Keyed by INDEX on purpose: the rows ARE positional and only grow and trim at the end.
          <Fragment key={i}>
            <div className={styles.row} data-testid={`${testIdPrefix}-param-row`}>
              <span className={styles.marker}>${n}</span>
              <TextInput
                testId={`${testIdPrefix}-param-label-${n}`}
                ariaLabel={`Parameter $${n} label`}
                placeholder="Label"
                maxLength={TEMPLATE_PARAM_LABEL_MAX_LENGTH}
                value={row.label}
                onChange={(label) => patch(i, { label })}
              />
              {row.anyText ? (
                // The Pattern cell stays, empty: the switch's own label already says Any text, and
                // the word twice in one row read as two settings.
                <span aria-hidden="true" />
              ) : (
                <TextInput
                  testId={`${testIdPrefix}-param-pattern-${n}`}
                  ariaLabel={`Parameter $${n} pattern`}
                  placeholder="^[A-Z]+-\d+$"
                  maxLength={TEMPLATE_PARAM_PATTERN_MAX_LENGTH}
                  value={row.pattern}
                  onChange={(pattern) => patch(i, { pattern })}
                />
              )}
              <TextInput
                testId={`${testIdPrefix}-param-max-${n}`}
                ariaLabel={`Parameter $${n} max length`}
                placeholder="200"
                inputMode="numeric"
                value={row.maxLength}
                onChange={(maxLength) => patch(i, { maxLength })}
              />
              <label className={styles.switchLabel} htmlFor={`${testIdPrefix}-param-any-${n}`}>
                <Switch
                  id={`${testIdPrefix}-param-any-${n}`}
                  testId={`${testIdPrefix}-param-any-${n}`}
                  checked={row.anyText}
                  onChange={(anyText) => patch(i, { anyText })}
                />
                Any text
              </label>
            </div>
            {row.anyText && (
              <ManageDialog.Hint testId={`${testIdPrefix}-param-any-hint-${n}`}>
                {ANY_TEXT_WARNING}
              </ManageDialog.Hint>
            )}
          </Fragment>
        )
      })}
    </>
  )
}
