// Who may touch which goal or task over the goals MCP (spec 2026-12-07, Authority).
//
// Pure functions over the store's view, the caller's session id and the card's CURRENT workspace.
// Nothing is kept between calls: a link added, an unlink, a task moved, a goal deleted or a card
// moved to another workspace changes the answer at the next call. Only the operator's links give a
// right: not `Goal.memorySessionIds`, not `Task.touchedBy`, not `originSessionId`.
import type { Goal, GoalsView, Task } from '../../../shared/schemas/goal'

type View = Pick<GoalsView, 'goals' | 'tasks'>

/** The task is in the card's workspace and linked to the session: the link a worker's right to it
 *  (`mark_task_done`, a Daily task) rests on. */
export function isLinkedHere(task: Task, sessionId: string, workspaceId: string): boolean {
  return task.workspaceId === workspaceId && task.sessionIds.includes(sessionId)
}

/** The goals this session works on: those of the tasks linked to it in `workspaceId`, while the
 *  goal exists in that workspace. A done linked task still counts, so the session can reopen it. */
export function sessionGoalIds(
  view: View,
  sessionId: string,
  workspaceId: string
): ReadonlySet<string> {
  const here = new Set(view.goals.filter((g) => g.workspaceId === workspaceId).map((g) => g.id))
  const ids = new Set<string>()
  for (const task of view.tasks) {
    if (!isLinkedHere(task, sessionId, workspaceId)) continue
    if (task.goalId !== null && here.has(task.goalId)) ids.add(task.goalId)
  }
  return ids
}

/** A task in the card's workspace that is linked to the session or sits in a goal it works on. */
export function canTouchTask(
  view: View,
  sessionId: string,
  workspaceId: string,
  task: Task
): boolean {
  if (task.workspaceId !== workspaceId) return false
  if (isLinkedHere(task, sessionId, workspaceId)) return true
  return task.goalId !== null && sessionGoalIds(view, sessionId, workspaceId).has(task.goalId)
}

/** A goal that the session works on (`sessionGoalIds` already keeps only goals in the card's
 *  workspace). */
export function canTouchGoal(
  view: View,
  sessionId: string,
  workspaceId: string,
  goal: Goal
): boolean {
  return sessionGoalIds(view, sessionId, workspaceId).has(goal.id)
}
