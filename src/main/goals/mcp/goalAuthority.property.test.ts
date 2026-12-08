// Invariants I0–I4 of the goal session authority (spec 2026-12-07, "Invariants"), as properties
// over random goals, tasks, links, memory relations and the card's workspace. LOCKED
// (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is the
// owner's act.
//
// The oracle below is written from the spec's Authority and Check order sections and never
// imports `goalAuthority.ts`, so a bug there cannot hide behind its own copy. Each property
// returns a boolean (fast-check fails the run on `false`).
import { describe, it } from 'vitest'
import fc from 'fast-check'
import { isDeepStrictEqual } from 'node:util'
import { createGoalsStore } from '../../persistence/goals'
import { createProposals } from '../proposals'
import { createMcpTools } from './mcpTools'
import type { Grant } from './goalTokens'
import type { McpToolOutcome } from '../../mcp/mcpEndpoint'
import type { Goal, GoalsView, Task } from '../../../shared/schemas/goal'

const ME = 's'
const OTHER = 'b'
const grant: Grant = { sessionId: ME, mode: 'worker' }

const GOALS = [
  { id: 'g1', workspaceId: 'w1' },
  { id: 'g2', workspaceId: 'w1' },
  { id: 'g3', workspaceId: 'w2' }
] as const
const TASK_IDS = ['t1', 't2', 't3', 't4', 't5', 't6'] as const
const WORKER_TOOLS = [
  'list_goals',
  'mark_task_done',
  'close_task',
  'reopen_task',
  'rename_task',
  'add_task',
  'rename_goal'
] as const
type Tool = (typeof WORKER_TOOLS)[number]
const STATUS_TOOLS: readonly Tool[] = ['mark_task_done', 'close_task', 'reopen_task']

interface SeedTask {
  id: string
  workspaceId: string
  goalId: string | null
  title: string
  status: 'open' | 'done'
  sessionIds: string[]
  createdAt: number
  doneAt: number | null
  doneBy: 'operator' | null
  originSessionId: string | null
  touchedBy: { sessionId: string; at: number }[]
}

interface World {
  tasks: SeedTask[]
  memoryGoals: string[]
  cardWs: string | null
}

interface Call {
  tool: Tool
  taskId: string
  goalId: string
  title: string
  name: string
}

function goalWs(id: string | null): string | undefined {
  return GOALS.find((g) => g.id === id)?.workspaceId
}

function taskArb(id: string): fc.Arbitrary<SeedTask> {
  return fc
    .record({
      goal: fc.constantFrom<string | null>('g1', 'g2', 'g3', null),
      dailyWs: fc.constantFrom('w1', 'w2'),
      status: fc.constantFrom<'open' | 'done'>('open', 'done'),
      sessionIds: fc.subarray([ME, OTHER]),
      touchedByMe: fc.boolean(),
      originMe: fc.boolean()
    })
    .map((t) => ({
      id,
      workspaceId: goalWs(t.goal) ?? t.dailyWs,
      goalId: t.goal,
      title: `Title ${id}`,
      status: t.status,
      sessionIds: t.sessionIds,
      createdAt: 1,
      doneAt: t.status === 'done' ? 2 : null,
      doneBy: t.status === 'done' ? ('operator' as const) : null,
      originSessionId: t.originMe ? ME : null,
      touchedBy: t.touchedByMe ? [{ sessionId: ME, at: 1 }] : []
    }))
}

const worldArb: fc.Arbitrary<World> = fc
  .record({
    tasks: fc.tuple(...TASK_IDS.map((id) => fc.option(taskArb(id), { nil: undefined }))),
    memoryGoals: fc.subarray(['g1', 'g2', 'g3']),
    cardWs: fc.constantFrom<string | null>('w1', 'w2', null)
  })
  .map((r) => ({
    tasks: r.tasks.filter((t): t is SeedTask => t !== undefined),
    memoryGoals: r.memoryGoals,
    cardWs: r.cardWs
  }))

const callArb: fc.Arbitrary<Call> = fc.record({
  tool: fc.constantFrom<Tool>(...WORKER_TOOLS),
  taskId: fc.constantFrom<string>(...TASK_IDS, 'nope'),
  goalId: fc.constantFrom('g1', 'g2', 'g3', 'nope'),
  title: fc.constantFrom(
    'Fresh title',
    '  Padded title  ',
    'Title t1',
    '',
    'x'.repeat(201),
    'a\u0007b'
  ),
  name: fc.constantFrom('Renamed goal', '  g1  ', 'g1', '', 'x'.repeat(81))
})

interface Rig {
  call: (c: Call) => McpToolOutcome
  view: () => GoalsView
}

function rig(w: World): Rig {
  const file = {
    version: 1,
    goals: GOALS.map((g) => ({
      id: g.id,
      workspaceId: g.workspaceId,
      name: g.id,
      createdAt: 1,
      memorySessionIds: w.memoryGoals.includes(g.id) ? [ME] : []
    })),
    tasks: w.tasks
  }
  const store = createGoalsStore({
    blobStore: { read: () => file, write: () => {}, backup: () => {} }
  })
  const tools = createMcpTools(
    () => store,
    createProposals(() => {}),
    (id) => (id === ME ? w.cardWs : null)
  )
  return { call: (c) => tools.call(c.tool, argsFor(c), grant), view: () => store.view() }
}

function argsFor(c: Call): Record<string, string> {
  if (c.tool === 'list_goals') return {}
  if (c.tool === 'rename_task') return { taskId: c.taskId, title: c.title }
  if (c.tool === 'add_task') return { goalId: c.goalId, title: c.title }
  if (c.tool === 'rename_goal') return { goalId: c.goalId, name: c.name }
  return { taskId: c.taskId }
}

/** The goals the caller is a member of: a link-made relation in the card's workspace only. */
function members(w: World): Set<string> {
  const out = new Set<string>()
  for (const t of w.tasks) {
    const linkedHere = w.cardWs !== null && t.sessionIds.includes(ME) && t.workspaceId === w.cardWs
    if (linkedHere && t.goalId !== null && goalWs(t.goalId) === w.cardWs) out.add(t.goalId)
  }
  return out
}

function taskRight(w: World, id: string): boolean {
  const t = w.tasks.find((x) => x.id === id)
  if (t === undefined || w.cardWs === null || t.workspaceId !== w.cardWs) return false
  return t.sessionIds.includes(ME) || (t.goalId !== null && members(w).has(t.goalId))
}

function ownLinked(w: World, id: string): boolean {
  const t = w.tasks.find((x) => x.id === id)
  return w.cardWs !== null && t?.workspaceId === w.cardWs && t.sessionIds.includes(ME)
}

function goalRight(w: World, id: string): boolean {
  return w.cardWs !== null && goalWs(id) === w.cardWs && members(w).has(id)
}

const onlyMe = (ids: readonly string[]): boolean => ids.every((x) => x === ME)

/** The spec's rule (Authority + Check order step 4), written here on its own. */
function allowed(w: World, c: Call): boolean {
  const rules: Record<Tool, () => boolean> = {
    list_goals: () => w.cardWs !== null,
    mark_task_done: () => ownLinked(w, c.taskId),
    close_task: () => taskRight(w, c.taskId),
    reopen_task: () => taskRight(w, c.taskId),
    rename_task: () =>
      taskRight(w, c.taskId) && onlyMe(w.tasks.find((t) => t.id === c.taskId)?.sessionIds ?? []),
    add_task: () => goalRight(w, c.goalId),
    rename_goal: () =>
      goalRight(w, c.goalId) &&
      w.tasks.filter((t) => t.goalId === c.goalId).every((t) => onlyMe(t.sessionIds))
  }
  return rules[c.tool]()
}

function hasControl(v: string): boolean {
  return [...v].some((ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code < 0x20 || code === 0x7f
  })
}

function valueOk(c: Call): boolean {
  const title = c.title.trim()
  const name = c.name.trim()
  if (c.tool === 'rename_task' || c.tool === 'add_task') {
    return title.length >= 1 && title.length <= 200 && !hasControl(title)
  }
  if (c.tool === 'rename_goal') return name.length >= 1 && name.length <= 80
  return true
}

const succeeded = (out: McpToolOutcome): boolean => out.kind === 'result' && !out.isError

/** What an allowed, valid call must leave in the view (I0). */
function showsChange(c: Call, before: GoalsView, after: GoalsView): boolean {
  const t = after.tasks.find((x) => x.id === c.taskId)
  const checks: Record<Tool, () => boolean> = {
    list_goals: () => true,
    mark_task_done: () => t?.status === 'done',
    close_task: () => t?.status === 'done',
    reopen_task: () => t?.status === 'open',
    rename_task: () => t?.title === c.title.trim(),
    add_task: () => after.tasks.length === before.tasks.length + 1,
    rename_goal: () => after.goals.find((g) => g.id === c.goalId)?.name === c.name.trim()
  }
  return checks[c.tool]()
}

function goalKept(c: Call, g: Goal, b: Goal): boolean {
  if (c.tool === 'rename_goal' && g.id === c.goalId)
    return isDeepStrictEqual({ ...g, name: b.name }, b)
  return isDeepStrictEqual(g, b)
}

function taskKept(c: Call, t: Task, b: Task): boolean {
  if (t.id !== c.taskId) return isDeepStrictEqual(t, b)
  if (STATUS_TOOLS.includes(c.tool)) {
    return isDeepStrictEqual({ ...t, status: b.status, doneAt: b.doneAt, doneBy: b.doneBy }, b)
  }
  if (c.tool === 'rename_task') return isDeepStrictEqual({ ...t, title: b.title }, b)
  return isDeepStrictEqual(t, b)
}

function addedOk(c: Call, before: GoalsView, after: GoalsView): boolean {
  if (c.tool !== 'add_task') return after.tasks.length === before.tasks.length
  const added = after.tasks[after.tasks.length - 1]
  return (
    after.tasks.length === before.tasks.length + 1 &&
    added?.goalId === c.goalId &&
    added.sessionIds.length === 0
  )
}

/** I2: a successful call changes only its tool's fields; no goal or task goes away. */
function onlyOwnFields(c: Call, before: GoalsView, after: GoalsView): boolean {
  const goalsOk =
    after.goals.length === before.goals.length &&
    after.goals.every((g, i) => goalKept(c, g, before.goals[i] as Goal))
  const tasksOk = after.tasks
    .slice(0, before.tasks.length)
    .every((t, i) => taskKept(c, t, before.tasks[i] as Task))
  return goalsOk && tasksOk && addedOk(c, before, after)
}

function listedGoalIds(out: McpToolOutcome): string[] | null {
  if (out.kind !== 'result' || out.isError) return null
  return (JSON.parse(out.text) as { goals: { id: string }[] }).goals.map((g) => g.id)
}

/** `fc.assert` with this file's run count; named `assert*` so the lint sees an assertion. */
function assertProperty(property: fc.IProperty<unknown>): void {
  fc.assert(property, { numRuns: 400 })
}

describe('goal session authority invariants', () => {
  it('a call the links allow succeeds', () => {
    assertProperty(
      fc.property(worldArb, callArb, (w, c) => {
        fc.pre(allowed(w, c) && valueOk(c))
        const r = rig(w)
        const before = r.view()
        return succeeded(r.call(c)) && showsChange(c, before, r.view())
      })
    )
  })

  it("a successful call was allowed by the links and the card's workspace", () => {
    assertProperty(
      fc.property(worldArb, callArb, (w, c) => !succeeded(rig(w).call(c)) || allowed(w, c))
    )
  })

  it('a worker tool changes only its own fields', () => {
    assertProperty(
      fc.property(worldArb, callArb, (w, c) => {
        const r = rig(w)
        const before = r.view()
        return !succeeded(r.call(c)) || onlyOwnFields(c, before, r.view())
      })
    )
  })

  it('a refused call changes nothing', () => {
    assertProperty(
      fc.property(worldArb, callArb, (w, c) => {
        const r = rig(w)
        const before = r.view()
        return succeeded(r.call(c)) || isDeepStrictEqual(r.view(), before)
      })
    )
  })

  it('memory, touch, origin or another workspace never grant', () => {
    assertProperty(
      fc.property(worldArb, (w) => {
        const listed = listedGoalIds(rig(w).call({ ...callArbSample, tool: 'list_goals' }))
        // No live card: refused. Otherwise exactly the link-made members, in the store's goal
        // order: a goal reached only through memorySessionIds, touchedBy, originSessionId or
        // another workspace is never listed.
        if (w.cardWs === null) return listed === null
        const m = members(w)
        return isDeepStrictEqual(
          listed,
          GOALS.map((g) => g.id).filter((id) => m.has(id))
        )
      })
    )
  })
})

const callArbSample: Call = {
  tool: 'list_goals',
  taskId: 'nope',
  goalId: 'nope',
  title: '',
  name: ''
}
