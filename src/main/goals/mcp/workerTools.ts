// The seven tools every non-planner session holds on the goals MCP server (spec 2026-12-07, Worker
// tools). Rights come from `goalAuthority.ts`, read from the CURRENT links and the card's CURRENT
// workspace at each call (`sessionWorkspace`); nothing is cached between calls, and the worker
// grant holds only the session id.
//
// Check order, each step refusing with its code and changing nothing: args shape
// (`invalid_params`), live card (`session_not_live`), target exists (`task_not_found`,
// `goal_not_found`; a goal or task of another workspace answers `goal_not_found` /
// `task_not_linked`), right (`task_not_linked`, `goal_not_linked`; then `task_linked_elsewhere` for
// a rename of a task another session is linked to, `goal_shared` for a rename of a goal with such
// a task), value schema (`title_invalid`, `name_invalid`), write. A value equal to the stored one
// (after the schema's trim) answers its success text and skips the write. No tool deletes, moves
// or links anything. A refusal is a short code and never echoes a title, a name or an id.
import { z } from 'zod'
import {
  GOAL_NAME_MAX,
  GoalNameSchema,
  TASK_TITLE_MAX,
  TaskSaveSchema,
  TaskTitleSchema,
  type Goal,
  type Task,
  type TaskStatus
} from '../../../shared/schemas/goal'
import type { GoalsStore } from '../../persistence/goals'
import type { McpToolDef, McpToolOutcome } from '../../mcp/mcpEndpoint'
import { canTouchGoal, canTouchTask, sessionGoalIds } from './goalAuthority'

export const LIST_GOALS = 'list_goals'
export const MARK_TASK_DONE = 'mark_task_done'
export const CLOSE_TASK = 'close_task'
export const REOPEN_TASK = 'reopen_task'
export const RENAME_TASK = 'rename_task'
export const ADD_TASK = 'add_task'
export const RENAME_GOAL = 'rename_goal'
/** The worker's tools, in the order `tools/list` gives them. */
export const WORKER_TOOLS = [
  LIST_GOALS,
  MARK_TASK_DONE,
  CLOSE_TASK,
  REOPEN_TASK,
  RENAME_TASK,
  ADD_TASK,
  RENAME_GOAL
] as const

/** Task and goal ids are main's own short ids; anything longer is not one. */
const ID_MAX = 200

export type ToolsStore = Pick<
  GoalsStore,
  | 'view'
  | 'setTaskStatus'
  | 'addTaskFromSession'
  | 'renameGoalFromSession'
  | 'renameTaskFromSession'
>

export const refused = (code: string): McpToolOutcome => ({
  kind: 'result',
  text: code,
  isError: true,
  code
})

export const ok = (text: string): McpToolOutcome => ({ kind: 'result', text, isError: false })

const idSchema = z.string().min(1).max(ID_MAX)
const EmptyArgsSchema = z.object({}).strict()
const TaskIdArgsSchema = z.object({ taskId: idSchema }).strict()
/** The shape only; the value's rules are the title / name schemas' (one boundary for each). */
const RenameTaskArgsSchema = z.object({ taskId: idSchema, title: z.string() }).strict()
const AddTaskArgsSchema = z.object({ goalId: idSchema, title: z.string() }).strict()
const RenameGoalArgsSchema = z.object({ goalId: idSchema, name: z.string() }).strict()

const taskIdProp = { type: 'string', description: 'The task id, from the task list or list_goals.' }
const goalIdProp = { type: 'string', description: 'The goal id, from list_goals.' }
const titleProp = { type: 'string', description: 'The task title, one line.' }
const nameProp = { type: 'string', description: 'The goal name, one line.' }

function def(name: string, description: string, properties: Record<string, unknown>): McpToolDef {
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false
    }
  }
}

const WORKER_DEFS: readonly McpToolDef[] = [
  def(
    LIST_GOALS,
    "List the goals this session works on (the goals of the tasks the operator linked to it) with every task's id, title and status, and its linked Daily tasks. A link the operator adds later shows here.",
    {}
  ),
  def(
    MARK_TASK_DONE,
    "Mark one of this session's own tasks done, by its id. Call it when the task is finished.",
    { taskId: taskIdProp }
  ),
  def(
    CLOSE_TASK,
    "Mark any task of a goal this session works on done, by its id (use mark_task_done for this session's own tasks).",
    { taskId: taskIdProp }
  ),
  def(
    REOPEN_TASK,
    'Reopen a done task, by its id: one linked to this session or any task of a goal this session works on.',
    { taskId: taskIdProp }
  ),
  def(
    RENAME_TASK,
    `Change a task's title, by its id: one linked to this session or any task of a goal this session works on, unless another session is linked to it. One line, at most ${TASK_TITLE_MAX} characters.`,
    { taskId: taskIdProp, title: titleProp }
  ),
  def(
    ADD_TASK,
    `Add a task to a goal this session works on. The title is one line, at most ${TASK_TITLE_MAX} characters. Returns the new task id.`,
    { goalId: goalIdProp, title: titleProp }
  ),
  def(
    RENAME_GOAL,
    `Rename a goal this session works on, unless another session works on it too. One line, at most ${GOAL_NAME_MAX} characters.`,
    { goalId: goalIdProp, name: nameProp }
  )
]

/** What one call works with: the store, one read of its view, the caller and its live workspace. */
interface Call {
  goals: ToolsStore
  view: ReturnType<ToolsStore['view']>
  sessionId: string
  workspaceId: string
}

type Handler = (args: unknown, sessionId: string) => McpToolOutcome

type Found<T> = { found: T } | { refusal: McpToolOutcome }

/** The task, when it exists, sits in the card's workspace and the caller holds the right
 *  (`linkedOnly`: only a task linked to the caller; otherwise a task of its goals too). */
function taskFor(c: Call, taskId: string, linkedOnly: boolean): Found<Task> {
  const task = c.view.tasks.find((t) => t.id === taskId)
  if (task === undefined) return { refusal: refused('task_not_found') }
  const allowed = linkedOnly
    ? task.workspaceId === c.workspaceId && task.sessionIds.includes(c.sessionId)
    : canTouchTask(c.view, c.sessionId, c.workspaceId, task)
  return allowed ? { found: task } : { refusal: refused('task_not_linked') }
}

/** The goal, when it exists in the card's workspace and the caller works on it. */
function goalFor(c: Call, goalId: string): Found<Goal> {
  const goal = c.view.goals.find((g) => g.id === goalId)
  if (goal === undefined || goal.workspaceId !== c.workspaceId) {
    return { refusal: refused('goal_not_found') }
  }
  return canTouchGoal(c.view, c.sessionId, c.workspaceId, goal)
    ? { found: goal }
    : { refusal: refused('goal_not_linked') }
}

const linkedToOther = (task: Task, sessionId: string): boolean =>
  task.sessionIds.some((id) => id !== sessionId)

export interface WorkerTools {
  /** `tools/list` for a worker. */
  readonly defs: readonly McpToolDef[]
  call(name: string, args: unknown, sessionId: string): McpToolOutcome
}

/** `store` is read per call: the goals store exists only after app-ready. */
export function createWorkerTools(
  store: () => ToolsStore,
  sessionWorkspace: (sessionId: string) => string | null
): WorkerTools {
  /** Steps 1 and 2 of the check order, then `run` with the live call. */
  function guarded<S extends z.ZodType>(
    schema: S,
    run: (args: z.infer<S>, c: Call) => McpToolOutcome
  ): Handler {
    return (args, sessionId) => {
      const parsed = schema.safeParse(args ?? {})
      if (!parsed.success) return { kind: 'invalid_params' }
      const workspaceId = sessionWorkspace(sessionId)
      if (workspaceId === null) return refused('session_not_live')
      const goals = store()
      return run(parsed.data, { goals, view: goals.view(), sessionId, workspaceId })
    }
  }

  function listGoals(_args: object, c: Call): McpToolOutcome {
    const mine = sessionGoalIds(c.view, c.sessionId, c.workspaceId)
    const row = (t: Task): { id: string; title: string; status: TaskStatus } => ({
      id: t.id,
      title: t.title,
      status: t.status
    })
    const goals = c.view.goals
      .filter((g) => mine.has(g.id))
      .map((g) => ({
        id: g.id,
        name: g.name,
        tasks: c.view.tasks.filter((t) => t.goalId === g.id).map(row)
      }))
    const dailyTasks = c.view.tasks
      .filter(
        (t) =>
          t.goalId === null && t.workspaceId === c.workspaceId && t.sessionIds.includes(c.sessionId)
      )
      .map(row)
    return ok(JSON.stringify({ goals, dailyTasks }))
  }

  /** A status tool: the same status again answers its text and writes nothing. */
  function statusTool(status: TaskStatus, text: string, linkedOnly: boolean): Handler {
    return guarded(TaskIdArgsSchema, (args, c) => {
      const target = taskFor(c, args.taskId, linkedOnly)
      if ('refusal' in target) return target.refusal
      if (target.found.status !== status) c.goals.setTaskStatus(target.found.id, status, 'session')
      return ok(text)
    })
  }

  const renameTask = guarded(RenameTaskArgsSchema, (args, c) => {
    const target = taskFor(c, args.taskId, false)
    if ('refusal' in target) return target.refusal
    if (linkedToOther(target.found, c.sessionId)) return refused('task_linked_elsewhere')
    const title = TaskTitleSchema.safeParse(args.title)
    if (!title.success) return refused('title_invalid')
    if (title.data !== target.found.title)
      c.goals.renameTaskFromSession(target.found.id, title.data)
    return ok('renamed')
  })

  const addTask = guarded(AddTaskArgsSchema, (args, c) => {
    const target = goalFor(c, args.goalId)
    if ('refusal' in target) return target.refusal
    // The sheet's own request schema, as the planner's `create_task`.
    const req = TaskSaveSchema.safeParse({
      workspaceId: target.found.workspaceId,
      goalId: target.found.id,
      title: args.title
    })
    if (!req.success) return refused('title_invalid')
    return ok(JSON.stringify({ id: c.goals.addTaskFromSession(req.data).id }))
  })

  const renameGoal = guarded(RenameGoalArgsSchema, (args, c) => {
    const target = goalFor(c, args.goalId)
    if ('refusal' in target) return target.refusal
    const goalId = target.found.id
    const shared = c.view.tasks.some((t) => t.goalId === goalId && linkedToOther(t, c.sessionId))
    if (shared) return refused('goal_shared')
    const name = GoalNameSchema.safeParse(args.name)
    if (!name.success) return refused('name_invalid')
    if (name.data !== target.found.name) c.goals.renameGoalFromSession(goalId, name.data)
    return ok('renamed')
  })

  const handlers: Record<(typeof WORKER_TOOLS)[number], Handler> = {
    [LIST_GOALS]: guarded(EmptyArgsSchema, listGoals),
    [MARK_TASK_DONE]: statusTool('done', 'done', true),
    [CLOSE_TASK]: statusTool('done', 'done', false),
    [REOPEN_TASK]: statusTool('open', 'reopened', false),
    [RENAME_TASK]: renameTask,
    [ADD_TASK]: addTask,
    [RENAME_GOAL]: renameGoal
  }

  return {
    defs: WORKER_DEFS,
    call(name: string, args: unknown, sessionId: string): McpToolOutcome {
      const handler = WORKER_TOOLS.find((t) => t === name)
      return handler === undefined ? { kind: 'invalid_params' } : handlers[handler](args, sessionId)
    }
  }
}
