// How many cards each workspace holds, by status: the workspace sheet's count pills, and the
// switcher icon's corner dot, which shows the top status in the workspaces NOT on screen (Needs
// you over Working over Idle; none when they hold no cards). Pure.
import type { RemoteSession } from '@shared/remote/protocol'
import type { Status } from '../ui/StatusMark'
import { statusOf } from './sessionModel'

export type StatusCounts = Record<Status, number>

/** The list's order: the sheet draws its pills in it, and the dot takes the first one present. */
export const STATUS_ORDER: readonly Status[] = ['needs', 'working', 'idle']

const zero = (): StatusCounts => ({ needs: 0, working: 0, idle: 0 })

export function countsByWorkspace(
  sessions: Record<string, RemoteSession>
): Record<string, StatusCounts> {
  const out: Record<string, StatusCounts> = {}
  for (const s of Object.values(sessions)) {
    const counts = (out[s.workspaceId] ??= zero())
    counts[statusOf(s)] += 1
  }
  return out
}

export function countsOf(
  byWorkspace: Record<string, StatusCounts>,
  workspaceId: string
): StatusCounts {
  return byWorkspace[workspaceId] ?? zero()
}

/** The dot's status. With no workspace on screen (the names not loaded yet) the list shows every
 *  card, so nothing is elsewhere. */
export function elsewhereStatus(
  byWorkspace: Record<string, StatusCounts>,
  shownId: string | null
): Status | null {
  if (shownId === null) return null
  const others = zero()
  for (const [id, counts] of Object.entries(byWorkspace)) {
    if (id === shownId) continue
    for (const status of STATUS_ORDER) others[status] += counts[status]
  }
  return STATUS_ORDER.find((status) => others[status] > 0) ?? null
}
