// Start sessions from goal tasks (spec 2026-10-19 goals, "Start from tasks without the planner").
//
// `startGoalSessions` is the `goals:start-sessions` body: it checks every task, finds ONE folder
// for the whole start (the goal's, else the workspace's, else the picker once), and asks for one
// launch per group through the API's launch seam (`ApiSeam.requestLaunch`): the terminal mounts
// hidden and the view never moves (spec Constraints, §2). The renderer sends ids and intents only;
// the folder and the name are main's.
//
// `startPlanner` is the `goals:plan` body ("Plan with Claude"): one planner session on a goal,
// through the same seam and the same folder fallback, refused while the hook port is not ours.
//
// `goalSpawnExtras` runs inside every spawn (`rawClaudeSpawn`): it links
// the tasks to the freshly minted session id and writes the prompt block from main's own records.
// Every non-planner session also gets the goals server: a worker token and its `--mcp-config` file
// (`mcp/`); of the worker tools only `mark_task_done` is pre-allowed (the case table on `goalSpawnExtras`). A
// planner gets its prompt, a planner token bound to its goal and the three planner tools instead,
// and is linked to nothing.
// Never logs a title, a name, a path or a token (`code=` only).
import type { Goal, GoalsStartRequest, Task } from '../../shared/schemas/goal'
import { GOAL_FOLDER_MISSING, HOOKS_UNAVAILABLE, LAUNCH_CANCELLED } from '../../shared/schemas/goal'
import { SessionNameSchema } from '../../shared/schemas/launch'
import type { GoalsStartResult } from '../../shared/ipc/contract'
import { GOAL_ERROR, type GoalsStore } from '../persistence/goals'
import { LAUNCH_FOLDER_MISSING, type LaunchRequest } from '../pty/launchSession'
import { requireClaudeVersion } from '../pty/inAppLaunch'
import { goalSessionOrder } from '../../shared/goals/goalSessionOrder'
import { buildPlannerPrompt, buildWorkerPrompt, taskSessionName } from './goalPrompt'
import type { GoalTokens } from './mcp/goalTokens'
import { MCP_SERVER_NAME, grantMcpConfig, type McpConfigs } from './mcp/mcpConfigFile'
import { MARK_TASK_DONE, PLANNER_TOOLS } from './mcp/mcpTools'

/** What a launch from goals carries on its durable recipe (`LaunchOverride.goalLaunch`). */
export type GoalLaunch =
  | { kind: 'worker'; taskIds: readonly string[]; markDone: boolean }
  | { kind: 'planner'; goalId: string }

/** What one spawn adds to the claude command (joined with memory's by `pty/spawnExtras.ts`).
 *  Every field null (and `taskIds` empty) = nothing added. */
export interface GoalSpawnExtras {
  appendPrompt: string | null
  mcpConfigPath: string | null
  allowedTools: string | null
  /** The tasks the block lists ([] when there is none): the memory index leaves them out. */
  taskIds: readonly string[]
}

const NO_EXTRAS: GoalSpawnExtras = {
  appendPrompt: null,
  mcpConfigPath: null,
  allowedTools: null,
  taskIds: []
}

/** The `--allowedTools` value: claude names an MCP tool `mcp__<server>__<tool>`, and pre-allowing
 *  it means the session never stops on a permission prompt for it (probed, claude 2.1.304). */
const MARK_TASK_DONE_ALLOWED = `mcp__${MCP_SERVER_NAME}__${MARK_TASK_DONE}`
/** A planner's three tools, comma-separated in the one `--allowedTools` value. */
const PLANNER_ALLOWED = PLANNER_TOOLS.map((tool) => `mcp__${MCP_SERVER_NAME}__${tool}`).join(',')

/** What a spawn needs to hand a session the goals server. */
export interface GoalMcpSpawn {
  /** SEC-6: only while THIS process holds the hook port, which serves the endpoint. */
  hookListening(): boolean
  tokens: Pick<GoalTokens, 'mint' | 'revoke' | 'markDoneFor' | 'noteMarkDone'>
  configs: Pick<McpConfigs, 'write' | 'remove'>
  /** `GOALS_MCP_URL`. */
  url: string
  /** A resume after a restart: whether the session's past-session record says the operator chose
   *  "Claude can mark tasks done" (tokens are memory-only, so this run cannot know). */
  pastTasksMarkDone(sessionId: string): boolean
  /** Code-only log sink. */
  log(message: string): void
}

export interface GoalSpawnDeps {
  store: GoalsStore
  /** null = no session gets the goals server (tests of the block alone). */
  mcp: GoalMcpSpawn | null
  /** A planner's session lines: the cleaned name of a session that worked on its goal, or null
   *  (`sessionNameOf`). */
  sessionName(id: string): string | null
}

function openTasks(tasks: readonly Task[]): Task[] {
  return tasks.filter((t) => t.status === 'open')
}

/** The goal the tasks share, or null when they span goals or are loose. */
function sharedGoalName(store: GoalsStore, tasks: readonly Task[]): string | null {
  const goalId = tasks[0]?.goalId ?? null
  if (goalId === null || tasks.some((t) => t.goalId !== goalId)) return null
  return store.view().goals.find((g) => g.id === goalId)?.name ?? null
}

/**
 * The extras for ONE spawn of `sessionId`. `previousSessionId` is the id this terminal's last
 * spawn minted (`LaunchOverride.lastSessionId`), null on its first spawn. Every non-planner spawn
 * gets the goals server (token + `--mcp-config`) while the hook port is ours; of the worker tools
 * only `mark_task_done` is pre-allowed.
 *
 * | Case                         | Links                                   | Block (open linked tasks) | `--allowedTools`         |
 * | planner spawn                | none (`plannerExtras`)                  | planner prompt            | its three                |
 * | worker launch, first spawn   | `linkMany(launch tasks)`                | yes                       | `markDone`               |
 * | worker launch, Reopen        | open tasks still linked to the old id   | yes                       | `markDone`               |
 * | plain fresh launch / Reopen  | none                                    | no                        | never                    |
 * | resume (same id, any origin) | as stored                               | yes                       | `markDoneFor` or past    |
 * | `mcp` null, port not ours, refused write | as above                    | without the tools line    | none                     |
 *
 * A non-null `previousSessionId` (a Reopen; a resume-terminal Reopen has it equal to `sessionId`)
 * has its goals token revoked and its config removed BEFORE the mint. The tools line comes
 * only with the config; the pre-allow only with both the config and the operator's choice (also
 * `noteMarkDone`). Each mint replaces any token the session had.
 */
export function goalSpawnExtras(
  deps: GoalSpawnDeps,
  sessionId: string,
  goalLaunch: GoalLaunch | null,
  resume: boolean,
  previousSessionId: string | null
): GoalSpawnExtras {
  const { store, mcp } = deps
  if (mcp !== null && previousSessionId !== null) {
    mcp.tokens.revoke(previousSessionId)
    mcp.configs.remove(previousSessionId)
  }
  if (goalLaunch?.kind === 'planner') return plannerExtras(deps, sessionId, goalLaunch.goalId)
  if (goalLaunch !== null) {
    const carried =
      previousSessionId === null
        ? goalLaunch.taskIds
        : openTasks(store.tasksForSession(previousSessionId)).map((t) => t.id)
    store.linkMany(carried, sessionId)
  }
  const tasks = goalLaunch === null && !resume ? [] : openTasks(store.tasksForSession(sessionId))
  const server = workerServer(mcp, sessionId, preAllowed(mcp, sessionId, goalLaunch, resume))
  return {
    appendPrompt: taskBlock(store, tasks, server.path !== null),
    mcpConfigPath: server.path,
    allowedTools: server.allowed,
    taskIds: tasks.map((t) => t.id)
  }
}

/** Whether this spawn pre-allows `mark_task_done`: a worker launch's `markDone`; on a resume this
 *  run's memory of the session or else its past-session record; a plain session never. */
function preAllowed(
  mcp: GoalMcpSpawn | null,
  sessionId: string,
  goalLaunch: GoalLaunch | null,
  resume: boolean
): boolean {
  if (goalLaunch?.kind === 'worker') return goalLaunch.markDone
  return (
    mcp !== null &&
    resume &&
    (mcp.tokens.markDoneFor(sessionId) || mcp.pastTasksMarkDone(sessionId))
  )
}

/** Mint the session's worker token and write its config (the worker grant names no workspace).
 *  `path` is null when the session must go without the server (no MCP, hook port not ours, a
 *  refused write); `allowed` is `mark_task_done` only when pre-allowed AND the config was written,
 *  and only then is the pre-allow recorded. */
function workerServer(
  mcp: GoalMcpSpawn | null,
  sessionId: string,
  allow: boolean
): { path: string | null; allowed: string | null } {
  if (mcp === null) return { path: null, allowed: null }
  const path = grantMcpConfig(mcp, 'goals', { sessionId, mode: 'worker' })
  if (path === null || !allow) return { path, allowed: null }
  mcp.tokens.noteMarkDone(sessionId)
  return { path, allowed: MARK_TASK_DONE_ALLOWED }
}

/** The prompt block: only when there are open linked tasks; the tools line when the server is on. */
function taskBlock(
  store: GoalsStore,
  tasks: readonly Task[],
  hasGoalTools: boolean
): string | null {
  if (tasks.length === 0) return null
  return buildWorkerPrompt({
    goalName: sharedGoalName(store, tasks),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title })),
    hasGoalTools
  })
}

/**
 * A planner's spawn: its prompt (the goal and its tasks now, the sessions that worked on them, the
 * three tools), a fresh planner token bound to its goal, the config file and the three tools
 * pre-allowed. The sessions go in `goalSessionOrder`'s order, uncapped: `buildPlannerPrompt` alone
 * applies the list budget and the caps, and `taskIds` are the tasks its prompt kept. Its prompt
 * names its tools, so all four come together or not at all: nothing when there is no MCP, the goal
 * is gone, the hook port is not ours (SEC-6) or the config write is refused.
 */
function plannerExtras(deps: GoalSpawnDeps, sessionId: string, goalId: string): GoalSpawnExtras {
  const { store, mcp } = deps
  const view = store.view()
  const goal = view.goals.find((g) => g.id === goalId)
  if (mcp === null || goal === undefined) return NO_EXTRAS
  const path = grantMcpConfig(mcp, 'goals', {
    sessionId,
    workspaceId: goal.workspaceId,
    mode: 'planner',
    goalId: goal.id
  })
  if (path === null) return NO_EXTRAS
  const tasks = view.tasks.filter((t) => t.goalId === goal.id)
  const prompt = buildPlannerPrompt({
    goalName: goal.name,
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status })),
    sessions: goalSessionOrder(tasks).map((s) => ({
      name: deps.sessionName(s.sessionId),
      id: s.sessionId,
      taskIds: s.taskIds
    }))
  })
  return {
    appendPrompt: prompt.text,
    mcpConfigPath: path,
    allowedTools: PLANNER_ALLOWED,
    taskIds: prompt.taskIds
  }
}

export interface StartGoalSessionsDeps {
  store: GoalsStore
  workspaces: { get(id: string): { defaultCwd: string | null } | null }
  /** The native folder picker, for Daily tasks only; null = cancelled. */
  pickDirectory(): Promise<string | null>
  /** The API seam's launch (sessionEngine.ts): registers the recipe and asks the renderer to mount
   *  the terminal hidden. Never takes the view. */
  requestLaunch(req: LaunchRequest): { terminalId: string; workspaceId: string }
  isDirectory(path: string): boolean
  claudeVersionAllowsLaunch(): boolean
  /** Code-only log sink. */
  log(message: string): void
}

/** ONE folder for a whole launch. A goal's launch uses the goal's folder only: a goal with none
 *  (made before folders were required, or a memory goal made for a session with no folder) throws
 *  `goal_folder_missing` and never opens the picker.
 *  Daily tasks (no goal): the workspace's folder, else the picker once; a cancelled picker
 *  throws `launch_cancelled`. */
async function pickLaunchFolder(
  goal: Goal | null,
  workspaceId: string,
  deps: Pick<StartGoalSessionsDeps, 'workspaces' | 'pickDirectory'>
): Promise<string> {
  if (goal !== null) {
    if (goal.defaultCwd === null) throw new Error(GOAL_FOLDER_MISSING)
    return goal.defaultCwd
  }
  const cwd = deps.workspaces.get(workspaceId)?.defaultCwd ?? (await deps.pickDirectory())
  if (cwd === null) throw new Error(LAUNCH_CANCELLED)
  return cwd
}

function requireFolder(
  cwd: string,
  deps: Pick<StartGoalSessionsDeps, 'isDirectory' | 'log'>
): void {
  if (deps.isDirectory(cwd)) return
  deps.log('[claude-watcher][goals] code=folder_missing')
  throw new Error(LAUNCH_FOLDER_MISSING)
}

/** Every task exists, is open, is in the workspace, and is in the goal when one is named. Throws
 *  the first refusal; returns the tasks of each group in the group's order. */
function checkTasks(req: GoalsStartRequest, store: GoalsStore): Task[][] {
  const view = store.view()
  if (req.goalId !== null) {
    const goal = view.goals.find((g) => g.id === req.goalId)
    if (goal === undefined) throw new Error(GOAL_ERROR.goalNotFound)
    if (goal.workspaceId !== req.workspaceId) throw new Error(GOAL_ERROR.workspaceMismatch)
  }
  return req.groups.map((group) =>
    group.taskIds.map((id) => {
      const task = view.tasks.find((t) => t.id === id)
      if (task === undefined || task.status !== 'open') throw new Error(GOAL_ERROR.taskNotFound)
      if (task.workspaceId !== req.workspaceId) throw new Error(GOAL_ERROR.workspaceMismatch)
      if (req.goalId !== null && task.goalId !== req.goalId) {
        throw new Error(GOAL_ERROR.workspaceMismatch)
      }
      return task
    })
  )
}

/**
 * Start one session per group. Refuses before anything launches: a task that is gone, closed or
 * elsewhere, a too-old claude (`claude_version`), a cancelled picker (`launch_cancelled`) or a
 * missing folder (`folder_missing`). The tasks are checked again after the picker, since the
 * operator can close one while it is open.
 */
export async function startGoalSessions(
  req: GoalsStartRequest,
  deps: StartGoalSessionsDeps
): Promise<GoalsStartResult> {
  checkTasks(req, deps.store)
  requireClaudeVersion(deps.claudeVersionAllowsLaunch)
  const goal = req.goalId === null ? null : deps.store.view().goals.find((g) => g.id === req.goalId)
  const cwd = await pickLaunchFolder(goal ?? null, req.workspaceId, deps)
  const groups = checkTasks(req, deps.store)
  requireFolder(cwd, deps)
  // Every request is built (and its name checked) before the first launch, so a refusal on a
  // later group launches nothing.
  const requests: LaunchRequest[] = groups.map((tasks) => ({
    cwd,
    // Titles are schema-checked already; the name check still runs, like a typed name.
    name: SessionNameSchema.parse(taskSessionName(tasks.map((t) => t.title))),
    workspaceId: req.workspaceId,
    goalLaunch: { kind: 'worker', taskIds: tasks.map((t) => t.id), markDone: req.markDone }
  }))
  const terminalIds = requests.map((launch) => deps.requestLaunch(launch).terminalId)
  return { terminalIds }
}

export interface StartPlannerDeps extends Omit<StartGoalSessionsDeps, 'store'> {
  store: GoalsStore
  /** SEC-6: the planner's tools are served on the hook port, so it must be ours. */
  hookListening(): boolean
}

/**
 * "Plan with Claude": one planner session on `goalId`, in the goal's workspace, named after the
 * goal (cut to the name limit), through the API's launch seam (the view never moves). Refuses
 * before anything launches: an unknown goal (`goal_not_found`), a hook port that is not ours
 * (`hooks_unavailable`: a planner without its tools is useless), a too-old claude, a cancelled
 * picker or a missing folder.
 */
export async function startPlanner(
  goalId: string,
  deps: StartPlannerDeps
): Promise<GoalsStartResult> {
  const find = (): Goal => {
    const goal = deps.store.view().goals.find((g) => g.id === goalId)
    if (goal === undefined) throw new Error(GOAL_ERROR.goalNotFound)
    return goal
  }
  const before = find()
  if (!deps.hookListening()) throw new Error(HOOKS_UNAVAILABLE)
  requireClaudeVersion(deps.claudeVersionAllowsLaunch)
  const cwd = await pickLaunchFolder(before, before.workspaceId, deps)
  // The goal can be deleted or renamed while the picker is open: read it again.
  const goal = find()
  requireFolder(cwd, deps)
  const launch: LaunchRequest = {
    cwd,
    name: SessionNameSchema.parse(taskSessionName([goal.name])),
    workspaceId: goal.workspaceId,
    goalLaunch: { kind: 'planner', goalId: goal.id }
  }
  return { terminalIds: [deps.requestLaunch(launch).terminalId] }
}
