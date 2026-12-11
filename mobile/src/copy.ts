// The phone's words (spec 2026-11-25 `## Copy`). Two sources, so a thing has one name on both
// screens:
//  - `REMOTE_TERMS` (`src/shared/copy/remoteTerms.ts`): the words new with the phone, shared with
//    the desktop;
//  - `DESKTOP_WORDS` below: words the desktop already types by hand (board columns, session
//    actions, dialog buttons). They cannot live in `REMOTE_TERMS`: the desktop's
//    `copyTerms.guard.test.ts` fails when a string of `terms.ts` is typed by hand elsewhere, and
//    the desktop types these. Same word, same value; `copy.test.ts` checks each still appears in
//    its desktop owner file, so a desktop rename turns it red.
import { REMOTE_TERMS } from '@shared/copy/remoteTerms'

export const DESKTOP_WORDS = {
  needsYou: 'Needs you',
  working: 'Working',
  idle: 'Idle',
  archive: 'Archive',
  delete: 'Delete',
  rename: 'Rename',
  newSession: 'New session',
  cancel: 'Cancel',
  folder: 'Folder',
  sessionName: 'Session name',
  sessions: 'Sessions',
  confirmDelete: 'Confirm delete',
  workspaces: 'Workspaces',
  launchFailed: 'Could not start the session.',
  terminal: 'Terminal',
  copied: 'Copied',
  open: 'Open',
  search: 'Search',
  pastSessions: 'Past sessions',
  pastLoadFailed: 'Could not load past sessions',
  noPastInWorkspace: 'No past sessions in this workspace.',
  couldNotOpenSession: 'Could not open the session',
  pastFolderMissing: 'That folder no longer exists',
  pastRunningElsewhere: 'This session is running in another terminal. Close it there first'
} as const

/** The Tags sheet's words (and `Done`, the sheet's close button) (spec 2026-12-10 phone tags, `## Copy`). `Tags` and `Global` are what the
 *  desktop already says (`PastSessionsPage.tsx`, `ScopeFilter.tsx`); the other two are new, same
 *  shape as `pairCodeInvalid`. */
export const TAG_WORDS = {
  tagsRow: 'Tags',
  global: 'Global',
  done: 'Done',
  tagsHint: 'Create and edit tags on the desktop.',
  tagsEmpty: 'No tags yet. Create and edit tags on the desktop.'
} as const

export const WORDS = { ...REMOTE_TERMS, ...DESKTOP_WORDS, ...TAG_WORDS } as const
