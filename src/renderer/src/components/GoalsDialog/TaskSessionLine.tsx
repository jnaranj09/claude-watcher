// The sessions working on one Goals sheet task, under its title (spec 2026-10-29 task ↔ session
// link). A live one is its status dot + word and its name, and a click opens its card
// (`SessionOpenButton`); it is read live from the board store, so it follows status and name
// changes. An archived one (linked, no longer on the board) is its Past sessions record's name and
// `· Past`, after the live ones, and a click reopens it the way Past sessions' Open does
// (`openOrFocusPast`); `TaskList` loads the records. A link with no record shows nothing. The
// focused view's task panel never draws this line: there the session is the one you are in.
import type { JSX } from 'react'
import type { Task } from '../../../../shared/schemas/goal'
import { PAST_SESSIONS_TERMS } from '../../copy/terms'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { selectSessionsById, useBoard } from '../../stores/boardStore'
import {
  focusLiveSession,
  openPastSession,
  selectPastSessions,
  usePastSessions
} from '../../stores/pastSessionsStore'
import { Button } from '../Button/Button'
import { useManageDialogContext } from '../ManageDialog/ManageDialog'
import { openOrFocusPast, pastSessionErrorMessage } from '../PastSessionsDialog/pastSessionsView'
import styles from './GoalsDialog.module.css'
import { OPEN, SessionOpenButton } from './SessionOpenButton'
import { archivedLinked, liveLinked, type ArchivedLink } from './taskSessions'

/** One archived session: busy on its own. A success, or a session already live whose card the
 *  view could go to, closes the sheet; any other refusal is the sheet's one result toast, in the
 *  Past sessions wording. */
function ArchivedSessionButton({ link }: { link: ArchivedLink }): JSX.Element {
  const { actions } = useManageDialogContext()
  const open = useAsyncAction(async (): Promise<void> => {
    actions.setError(null)
    try {
      await openOrFocusPast(() => openPastSession(link.id), focusLiveSession, link.id)
      actions.close()
    } catch (err) {
      actions.setError(pastSessionErrorMessage(err))
    }
  })
  return (
    <Button
      variant="ghost"
      size="sm"
      testId={`task-session-past-${link.id}`}
      title={`${OPEN} ${link.name}`}
      busy={open.busy}
      onClick={() => void open.run()}
    >
      {/* The spaces are text only (a flex box draws the gaps): the name reads `<name> · Past`. */}
      <span className={`${styles.taskSession} ${styles.taskSessionArchived}`}>
        <span className={styles.taskSessionName}>{link.name}</span>{' '}
        <span className={styles.taskSessionPast} aria-hidden>
          ·
        </span>{' '}
        <span className={styles.taskSessionPast}>{PAST_SESSIONS_TERMS.short}</span>
      </span>
    </Button>
  )
}

export function TaskSessionLine({ task }: { task: Task }): JSX.Element | null {
  const sessionsById = useBoard(selectSessionsById)
  // Not loaded yet = no records, so no archived entries until `TaskList`'s load lands.
  const records = usePastSessions(selectPastSessions)
  const sessions = liveLinked(task, sessionsById)
  const archived = archivedLinked(task, sessionsById, records)
  if (sessions.length === 0 && archived.length === 0) return null

  return (
    <span className={styles.taskSessions} data-testid={`task-sessions-${task.id}`}>
      {sessions.map((s) => (
        <SessionOpenButton key={s.id} session={s} testId={`task-session-open-${s.id}`} />
      ))}
      {archived.map((link) => (
        <ArchivedSessionButton key={link.id} link={link} />
      ))}
    </span>
  )
}
