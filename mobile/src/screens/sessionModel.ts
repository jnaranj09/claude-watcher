// What a screen needs to know about a board card: which status shape it gets, whether Allow and
// Deny show, how old it is, and what TalkBack reads. Pure. The card itself is `RemoteSession` (the
// desktop board's card plus `terminalId`); main owns its truth, the phone only reads it.
import type { RemoteSession } from '@shared/remote/protocol'
import type { ConnectionState } from '../connection/state'
import { WORDS } from '../copy'
import type { Status } from '../ui/StatusMark'
import type { ColorRoles } from '../ui/tokens'

export type ColumnKey = 'needs-you' | 'working' | 'idle'

export const COLUMN_ORDER: readonly ColumnKey[] = ['needs-you', 'working', 'idle']

export function columnLabel(column: ColumnKey): string {
  return { 'needs-you': WORDS.needsYou, working: WORDS.working, idle: WORDS.idle }[column]
}

export function statusOf(session: RemoteSession): Status {
  return { 'needs-you': 'needs', working: 'working', idle: 'idle' }[session.column] as Status
}

/**
 * The status line of a session: its column's word, then ` · <tool>` only while a tool waits
 * (`Needs you · Bash`). One helper, so the terminal screen's subtitle and the Chat view's status row
 * read one text (spec 2026-12-16 "Phone" Status row, I21).
 */
export function sessionStatusLine(session: RemoteSession): string {
  const tool = session.pendingToolName
  const word = columnLabel(session.column)
  return tool === undefined || tool === '' ? word : `${word} · ${tool}`
}

/**
 * The status words under a terminal's name, and in its Chat status row: the session's status line
 * while the desktop answers; else what the screen shows instead (`Connecting…`, or the last known
 * screen), never a status drawn as live (mobile-design.md). Undefined: connected, no card.
 */
export function screenStatusLine(
  state: ConnectionState,
  session: RemoteSession | undefined
): string | undefined {
  if (state !== 'connected')
    return state === 'connecting' ? WORDS.connecting : WORDS.lastKnownScreen
  return session === undefined ? undefined : sessionStatusLine(session)
}

/**
 * The colour of the status word under the terminal's name: the same colour as the session's
 * status mark (Needs you gold ink, Working blue). Idle stays grey. While the desktop does not
 * answer, every status is grey: no status is drawn as live (mobile-design.md).
 */
export function subtitleTone(column: ColumnKey, connected: boolean): keyof ColorRoles {
  if (!connected) return 'onVar'
  const tones: Record<ColumnKey, keyof ColorRoles> = {
    'needs-you': 'needsInk',
    working: 'working',
    idle: 'onVar'
  }
  return tones[column]
}

/**
 * Allow and Deny show only while the session waits for permission and its pending tool is not
 * `AskUserQuestion` (spec §9): a question prompt needs typed text, and `NeedsAttention` has no
 * prompt to answer.
 */
export function showsApproval(session: RemoteSession | undefined): boolean {
  return (
    session !== undefined &&
    session.status === 'NeedsPermission' &&
    session.pendingToolName !== 'AskUserQuestion'
  )
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function ageLabel(enteredAt: number, now: number): string {
  const ms = Math.max(0, now - enteredAt)
  if (ms < MINUTE) return WORDS.ageNow
  if (ms < HOUR) return WORDS.ageMinutes(Math.floor(ms / MINUTE))
  if (ms < DAY) return WORDS.ageHours(Math.floor(ms / HOUR))
  return WORDS.ageDays(Math.floor(ms / DAY))
}

/** `Bash: npm run test`, or the tool's name alone, or nothing when no tool waits. */
export function pendingCommand(session: RemoteSession): string | null {
  const tool = session.pendingToolName
  if (tool === undefined || tool === '') return null
  const detail = session.pendingToolDetail
  return detail === undefined || detail === '' ? tool : `${tool}: ${detail}`
}

/** The card's TalkBack text: name, status, what it waits for, workspace, age. */
export function cardLabel(
  session: RemoteSession,
  workspaceName: string | null,
  now: number
): string {
  const parts = [session.sessionName, columnLabel(session.column)]
  const pending = pendingCommand(session)
  if (pending !== null) parts.push(pending)
  if (workspaceName !== null) parts.push(workspaceName)
  parts.push(ageLabel(session.enteredColumnAt, now))
  return parts.join(', ')
}
