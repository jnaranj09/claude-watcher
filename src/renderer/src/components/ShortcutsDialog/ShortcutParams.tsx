// The shortcut form's Parameters section: the rows for the text's `$n`, their hint, and the
// templates that take their prompt from this shortcut.
import type { JSX } from 'react'
import type { Shortcut } from '../../../../shared/ipc/contract'
import { selectTemplates, useTemplates } from '../../stores/templatesStore'
import { ManageDialog } from '../ManageDialog/ManageDialog'
import { ParamRows } from '../ParamRows/ParamRows'
import type { ParamDraft } from '../ParamRows/paramDrafts'

export interface ShortcutParamsProps {
  /** The saved shortcut (null for the New form): who uses it, and whether a rule is Any text. */
  shortcut: Shortcut | null
  rows: ParamDraft[]
  onChange: (next: ParamDraft[]) => void
}

export function ShortcutParams({ shortcut, rows, onChange }: ShortcutParamsProps): JSX.Element {
  // The renderer's template list, as the rules' "used by" counts read theirs.
  const templates = useTemplates(selectTemplates)
  const usedBy =
    shortcut === null ? [] : templates.filter((t) => t.promptShortcutId === shortcut.id)
  const hasAnyText = shortcut !== null && shortcut.params.some((p) => p.pattern === null)
  return (
    <>
      {rows.length > 0 && (
        <>
          <ManageDialog.Label>Parameters</ManageDialog.Label>
          <ParamRows rows={rows} onChange={onChange} testIdPrefix="shortcut" />
          <ManageDialog.Hint testId="shortcut-params-hint">
            Parameters apply when a template uses this shortcut. A template can use it only when
            every parameter has a label. The expander box does not check them.
          </ManageDialog.Hint>
        </>
      )}
      {usedBy.length > 0 && (
        <ManageDialog.Hint testId="shortcut-used-by">
          Used by templates: {usedBy.map((t) => t.name).join(', ')}.
          {hasAnyText &&
            ' Their API and phone launches accept any text for the Any text parameters.'}
        </ManageDialog.Hint>
      )}
    </>
  )
}
