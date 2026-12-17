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
import { GLOBAL_LABEL, TAGS_LABEL } from '@shared/copy/tagTerms'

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

/** The Tags sheet's words. `Tags` and `Global` come from `src/shared/copy/tagTerms.ts`, which
 *  the desktop reads too; the hint and the empty line are new, same shape as `pairCodeInvalid`. */
export const TAG_WORDS = {
  tagsRow: TAGS_LABEL,
  global: GLOBAL_LABEL,
  done: 'Done',
  tagsHint: 'Create and edit tags on the desktop.',
  tagsEmpty: 'No tags yet. Create and edit tags on the desktop.'
} as const

/** The Chat view's words the desktop already types (spec 2026-12-16 `## Copy`, reused). Not in
 *  `DESKTOP_WORDS`: that list's owner check (`copy.test.ts` `OWNERS`) would need a new entry per
 *  word, and an existing test is not edited in passing. Same value as the desktop's:
 *  `couldNotCopy` is `src/renderer/src/terminal/EmbeddedTerminal.tsx`'s copy failure, `showMore`
 *  the Memory dialog's next page. */
export const CHAT_WORDS = {
  couldNotCopy: 'Could not copy.',
  /** The Chat view's earlier page. */
  showMore: 'Show more',
  /** Copy's label for 2 s after a copy. */
  copiedCheck: `✓ ${DESKTOP_WORDS.copied}`
} as const

export const WORDS = { ...REMOTE_TERMS, ...DESKTOP_WORDS, ...TAG_WORDS, ...CHAT_WORDS } as const
