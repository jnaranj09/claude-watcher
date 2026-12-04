// `DESKTOP_WORDS` is a hand copy of words the desktop types in its renderer (`@shared` cannot reach
// `src/renderer`, and the desktop's `copyTerms.guard.test.ts` keeps them out of `REMOTE_TERMS`).
// Each word must still appear, as a quoted string or JSX text, in the desktop file that owns it:
// a desktop rename turns this red, so the phone cannot keep saying the old word.
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DESKTOP_WORDS } from './copy'

const RENDERER = fileURLToPath(new URL('../../src/renderer/src/', import.meta.url))

/** Where the desktop types each word. */
export const OWNERS: Record<keyof typeof DESKTOP_WORDS, string> = {
  needsYou: 'components/StatusDot/statusLabel.ts',
  working: 'components/StatusDot/statusLabel.ts',
  idle: 'components/StatusDot/statusLabel.ts',
  archive: 'views/FocusedSession.tsx',
  delete: 'components/StopConfirm/StopConfirm.tsx',
  rename: 'components/SessionNameDialog/SessionNameDialog.tsx',
  newSession: 'views/FocusedSession.tsx',
  cancel: 'components/StopConfirm/StopConfirm.tsx',
  folder: 'components/TemplatesDialog/TemplateForm.tsx',
  sessionName: 'components/SessionNameDialog/SessionNameDialog.tsx',
  sessions: 'components/SessionsDialog/SessionsDialog.tsx',
  confirmDelete: 'components/ManageDialog/ManageDialogParts.tsx',
  workspaces: 'components/WorkspacesDialog/WorkspacesDialog.tsx',
  launchFailed: 'lib/namePromptFlow.ts',
  terminal: 'terminal/EmbeddedTerminal.tsx',
  copied: 'terminal/EmbeddedTerminal.tsx',
  open: 'components/GoalsDialog/SessionOpenButton.tsx',
  search: 'components/PastSessionsDialog/PastSessionsPage.tsx',
  pastSessions: 'copy/terms.ts',
  pastLoadFailed: 'copy/terms.ts',
  noPastInWorkspace: 'components/PastSessionsDialog/pastSessionsView.ts',
  couldNotOpenSession: 'components/PastSessionsDialog/pastSessionsView.ts',
  pastNotFound: 'components/PastSessionsDialog/pastSessionsView.ts',
  pastFolderMissing: 'components/PastSessionsDialog/pastSessionsView.ts',
  pastAlreadyOpen: 'components/PastSessionsDialog/pastSessionsView.ts',
  pastRunningElsewhere: 'components/PastSessionsDialog/pastSessionsView.ts'
}

export function types(source: string, word: string): boolean {
  return [`'${word}'`, `"${word}"`, `\`${word}\``, `>${word}<`].some((form) =>
    source.includes(form)
  )
}

describe('DESKTOP_WORDS', () => {
  it('has an owner file for every word', () => {
    expect(Object.keys(OWNERS).sort()).toEqual(Object.keys(DESKTOP_WORDS).sort())
  })

  it.each(Object.entries(DESKTOP_WORDS))(
    '%s (%s) is still typed in its desktop file',
    (key, word) => {
      const owner = OWNERS[key as keyof typeof DESKTOP_WORDS]
      expect(
        types(readFileSync(RENDERER + owner, 'utf8'), word),
        `${owner} no longer types "${word}"`
      ).toBe(true)
    }
  )

  it('the check itself tells a typed word from an absent one', () => {
    expect(types("const a = 'Archive'", 'Archive')).toBe(true)
    expect(types('<b>Archive</b>', 'Archive')).toBe(true)
    expect(types("const a = 'Archived'", 'Archive')).toBe(false)
  })
})
