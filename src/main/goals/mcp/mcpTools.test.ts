// Which tools a grant gets, the worker tools (authority from links and the card's workspace) and the
// planner tools (specs 2026-10-19 goals, 2026-12-07 goal session authority).
import { describe, it, expect, vi } from 'vitest'
import { createGoalsStore, type GoalsStore } from '../../persistence/goals'
import {
  ADD_TASK,
  CLOSE_TASK,
  LIST_GOALS,
  MARK_TASK_DONE,
  RENAME_GOAL,
  RENAME_TASK,
  REOPEN_TASK,
  WORKER_TOOLS,
  createMcpTools
} from './mcpTools'
import type { Grant } from './goalTokens'
import { GOAL_NAME_MAX } from '../../../shared/schemas/goal'
import { createProposals } from '../proposals'
import type { McpToolOutcome } from '../../mcp/mcpEndpoint'

const worker: Grant = { sessionId: 's', mode: 'worker' }

describe('goals MCP tools', () => {
  it('a worker gets the seven worker tools, in order, with strict schemas', () => {
    const tools = createMcpTools(
      () => createGoalsStore(),
      createProposals(() => {}),
      () => 'w1'
    )
    const listed = tools.list(worker)
    expect(listed.map((t) => t.name)).toEqual(WORKER_TOOLS)
    expect(listed.find((t) => t.name === MARK_TASK_DONE)).toEqual(
      expect.objectContaining({
        inputSchema: {
          type: 'object',
          properties: { taskId: expect.objectContaining({ type: 'string' }) },
          required: ['taskId'],
          additionalProperties: false
        }
      })
    )
    for (const t of listed) {
      expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
    }
  })

  it('a taskId that is not a short non-empty string is invalid params, before the store', () => {
    const tools = createMcpTools(
      () => {
        throw new Error('store must not be read')
      },
      createProposals(() => {}),
      () => 'w1'
    )
    for (const args of [{ taskId: '' }, { taskId: 7 }, { taskId: 'x'.repeat(201) }, null]) {
      expect(tools.call(MARK_TASK_DONE, args, worker)).toEqual({ kind: 'invalid_params' })
    }
  })
})

interface Rig {
  store: GoalsStore
  writes: {
    setTaskStatus: ReturnType<typeof vi.fn<GoalsStore['setTaskStatus']>>
    addTaskFromSession: ReturnType<typeof vi.fn<GoalsStore['addTaskFromSession']>>
    renameGoalFromSession: ReturnType<typeof vi.fn<GoalsStore['renameGoalFromSession']>>
    renameTaskFromSession: ReturnType<typeof vi.fn<GoalsStore['renameTaskFromSession']>>
  }
  tools: ReturnType<typeof createMcpTools>
  /** The card's workspace the seam answers; change it to move the card. */
  card: { ws: string | null }
  ids: {
    g1: string
    g2: string
    t1: string
    t2: string
    t3: string
    t4: string
    d1: string
    d2: string
  }
  call: (name: string, args: unknown) => McpToolOutcome
}

/** Goal g1 (w1): t1 linked to `s`, t2 and t3 (done) unlinked; goal g2 in w2 with t4; Daily d1
 *  linked to `s`, Daily d2 linked to `b`. The card of `s` is in w1. */
function rig(): Rig {
  let n = 0
  const store = createGoalsStore({ newId: () => `id${++n}`, now: () => 5 })
  const g1 = store.saveGoal({ workspaceId: 'w1', name: 'Ship v2' }, '/work').saved.id
  const g2 = store.saveGoal({ workspaceId: 'w2', name: 'Other' }, '/work').saved.id
  const task = (workspaceId: string, goalId: string | null, title: string): string =>
    store.saveTask({ workspaceId, goalId, title }).saved.id
  const t1 = task('w1', g1, 'Write the spec')
  const t2 = task('w1', g1, 'Cut the release')
  const t3 = task('w1', g1, 'Tag it')
  const t4 = task('w2', g2, 'Elsewhere')
  const d1 = task('w1', null, 'Daily mine')
  const d2 = task('w1', null, 'Daily theirs')
  store.setTaskStatus(t3, 'done', 'operator')
  store.linkMany([t1, d1], 's')
  store.linkMany([d2], 'b')
  const writes = {
    setTaskStatus: vi.fn(store.setTaskStatus),
    addTaskFromSession: vi.fn(store.addTaskFromSession),
    renameGoalFromSession: vi.fn(store.renameGoalFromSession),
    renameTaskFromSession: vi.fn(store.renameTaskFromSession)
  }
  const card: { ws: string | null } = { ws: 'w1' }
  const tools = createMcpTools(
    () => ({ ...store, ...writes }),
    createProposals(() => {}),
    () => card.ws
  )
  return {
    store,
    writes,
    tools,
    card,
    ids: { g1, g2, t1, t2, t3, t4, d1, d2 },
    call: (name, args) => tools.call(name, args, worker)
  }
}

const refusal = (code: string): McpToolOutcome => ({
  kind: 'result',
  text: code,
  isError: true,
  code
})
const success = (text: string): McpToolOutcome => ({ kind: 'result', text, isError: false })
const statusOf = (r: Rig, id: string): string | undefined =>
  r.store.view().tasks.find((t) => t.id === id)?.status
const titleOf = (r: Rig, id: string): string | undefined =>
  r.store.view().tasks.find((t) => t.id === id)?.title
const noWrites = (r: Rig): void => {
  for (const spy of Object.values(r.writes)) expect(spy).not.toHaveBeenCalled()
}

describe('worker tools', () => {
  it('list_goals lists the goals of its linked tasks with every task, and its Daily tasks', () => {
    const r = rig()
    expect(r.call('list_goals', {})).toEqual(
      success(
        JSON.stringify({
          goals: [
            {
              id: r.ids.g1,
              name: 'Ship v2',
              tasks: [
                { id: r.ids.t1, title: 'Write the spec', status: 'open' },
                { id: r.ids.t2, title: 'Cut the release', status: 'open' },
                { id: r.ids.t3, title: 'Tag it', status: 'done' }
              ]
            }
          ],
          dailyTasks: [{ id: r.ids.d1, title: 'Daily mine', status: 'open' }]
        })
      )
    )
    expect(r.tools.call('list_goals', undefined, worker)).toEqual(r.call('list_goals', {}))
    noWrites(r)
  })

  it('list_goals with no link answers empty lists', () => {
    const r = rig()
    r.store.unlink(r.ids.t1, 's')
    r.store.unlink(r.ids.d1, 's')
    expect(r.call('list_goals', {})).toEqual(success('{"goals":[],"dailyTasks":[]}'))
  })

  it('list_goals lists goals in view.goals order, not in the order the linked tasks were stored', () => {
    let n = 0
    const store = createGoalsStore({ newId: () => `id${++n}`, now: () => 5 })
    const gA = store.saveGoal({ workspaceId: 'w1', name: 'A' }, '/work').saved.id
    const gB = store.saveGoal({ workspaceId: 'w1', name: 'B' }, '/work').saved.id
    const tB = store.saveTask({ workspaceId: 'w1', goalId: gB, title: 'B1' }).saved.id
    const tA = store.saveTask({ workspaceId: 'w1', goalId: gA, title: 'A1' }).saved.id
    store.setTaskStatus(tA, 'done', 'operator')
    store.linkMany([tB, tA], 's')
    const tools = createMcpTools(
      () => store,
      createProposals(() => {}),
      () => 'w1'
    )
    expect(tools.call('list_goals', {}, worker)).toEqual(
      success(
        JSON.stringify({
          goals: [
            { id: gA, name: 'A', tasks: [{ id: tA, title: 'A1', status: 'done' }] },
            { id: gB, name: 'B', tasks: [{ id: tB, title: 'B1', status: 'open' }] }
          ],
          dailyTasks: []
        })
      )
    )
  })

  it('mark_task_done keeps its linked-only right: a sibling task answers task_not_linked, close_task closes it', () => {
    const r = rig()
    expect(r.call('mark_task_done', { taskId: r.ids.t2 })).toEqual(refusal('task_not_linked'))
    expect(statusOf(r, r.ids.t2)).toBe('open')
    expect(r.call('close_task', { taskId: r.ids.t2 })).toEqual(success('done'))
    expect(statusOf(r, r.ids.t2)).toBe('done')
    expect(r.call('mark_task_done', { taskId: r.ids.t1 })).toEqual(success('done'))
    expect(statusOf(r, r.ids.t1)).toBe('done')
  })

  it('reopen_task reopens a done task of its goal; an open one is a no-write success', () => {
    const r = rig()
    expect(r.call('reopen_task', { taskId: r.ids.t3 })).toEqual(success('reopened'))
    expect(statusOf(r, r.ids.t3)).toBe('open')
    r.writes.setTaskStatus.mockClear()
    expect(r.call('reopen_task', { taskId: r.ids.t3 })).toEqual(success('reopened'))
    expect(r.writes.setTaskStatus).not.toHaveBeenCalled()
  })

  it('close_task on a done task answers done and writes nothing', () => {
    const r = rig()
    expect(r.call('close_task', { taskId: r.ids.t3 })).toEqual(success('done'))
    noWrites(r)
  })

  it('rename_task, add_task and rename_goal answer renamed / the new id / renamed and change the view', () => {
    const r = rig()
    expect(r.call('rename_task', { taskId: r.ids.t2, title: 'Ship it' })).toEqual(
      success('renamed')
    )
    expect(titleOf(r, r.ids.t2)).toBe('Ship it')
    const added = r.call('add_task', { goalId: r.ids.g1, title: 'New one' })
    expect(added).toMatchObject({ kind: 'result', isError: false })
    const newId = JSON.parse((added as { text: string }).text).id as string
    expect(r.store.view().tasks.find((t) => t.id === newId)).toMatchObject({
      goalId: r.ids.g1,
      title: 'New one',
      sessionIds: []
    })
    expect(r.call('rename_goal', { goalId: r.ids.g1, name: 'Ship v3' })).toEqual(success('renamed'))
    expect(r.store.view().goals.find((g) => g.id === r.ids.g1)?.name).toBe('Ship v3')
  })

  it('a Daily task linked to the session can be renamed and closed; add_task needs a goal', () => {
    const r = rig()
    expect(r.call('rename_task', { taskId: r.ids.d1, title: 'Daily new' })).toEqual(
      success('renamed')
    )
    expect(r.call('close_task', { taskId: r.ids.d1 })).toEqual(success('done'))
    expect(r.call('close_task', { taskId: r.ids.d2 })).toEqual(refusal('task_not_linked'))
  })

  it('a same-value rename skips the write, a whitespace variant included', () => {
    const r = rig()
    expect(r.call('rename_task', { taskId: r.ids.t1, title: 'Write the spec ' })).toEqual(
      success('renamed')
    )
    expect(r.call('rename_task', { taskId: r.ids.t1, title: 'Write the spec' })).toEqual(
      success('renamed')
    )
    expect(r.call('rename_goal', { goalId: r.ids.g1, name: ' Ship v2' })).toEqual(
      success('renamed')
    )
    noWrites(r)
  })

  it('a session cannot rename a task or goal another session works on', () => {
    const r = rig()
    r.store.link(r.ids.t2, 'b')
    expect(r.call('rename_task', { taskId: r.ids.t2, title: 'Hijack' })).toEqual(
      refusal('task_linked_elsewhere')
    )
    expect(r.call('rename_goal', { goalId: r.ids.g1, name: 'Hijack' })).toEqual(
      refusal('goal_shared')
    )
    // One task linked to both this session and another is shared too (t1 is linked to `s`).
    r.store.unlink(r.ids.t2, 'b')
    r.store.link(r.ids.t1, 'b')
    expect(r.call('rename_goal', { goalId: r.ids.g1, name: 'Hijack' })).toEqual(
      refusal('goal_shared')
    )
    expect(r.call('rename_task', { taskId: r.ids.t1, title: 'Hijack' })).toEqual(
      refusal('task_linked_elsewhere')
    )
    // A done task of the goal linked to another session counts as well.
    r.store.unlink(r.ids.t1, 'b')
    r.store.link(r.ids.t3, 'b')
    expect(r.call('rename_goal', { goalId: r.ids.g1, name: 'Hijack' })).toEqual(
      refusal('goal_shared')
    )
    expect(titleOf(r, r.ids.t2)).toBe('Cut the release')
    noWrites(r)
  })

  it('refuses in the check order and writes nothing', () => {
    const r = rig()
    // 1: args shape
    for (const args of [{}, { taskId: '' }, { taskId: r.ids.t1, extra: 1 }, { taskId: 7 }]) {
      expect(r.call('close_task', args)).toEqual({ kind: 'invalid_params' })
    }
    expect(r.call('rename_task', { taskId: r.ids.t1 })).toEqual({ kind: 'invalid_params' })
    expect(r.call('add_task', { goalId: r.ids.g1, title: 'x', more: 1 })).toEqual({
      kind: 'invalid_params'
    })
    expect(r.call('rename_goal', { goalId: 'x'.repeat(201), name: 'n' })).toEqual({
      kind: 'invalid_params'
    })
    expect(r.call('list_goals', { x: 1 })).toEqual({ kind: 'invalid_params' })
    // 3: target exists
    expect(r.call('close_task', { taskId: 'nope' })).toEqual(refusal('task_not_found'))
    expect(r.call('rename_task', { taskId: 'nope', title: 'x' })).toEqual(refusal('task_not_found'))
    expect(r.call('add_task', { goalId: 'nope', title: 'x' })).toEqual(refusal('goal_not_found'))
    expect(r.call('rename_goal', { goalId: 'nope', name: 'x' })).toEqual(refusal('goal_not_found'))
    // a goal in another workspace is not found; a task in another workspace is not linked
    expect(r.call('rename_goal', { goalId: r.ids.g2, name: 'x' })).toEqual(
      refusal('goal_not_found')
    )
    expect(r.call('add_task', { goalId: r.ids.g2, title: 'x' })).toEqual(refusal('goal_not_found'))
    expect(r.call('close_task', { taskId: r.ids.t4 })).toEqual(refusal('task_not_linked'))
    // 4: right
    r.store.unlink(r.ids.t1, 's')
    expect(r.call('close_task', { taskId: r.ids.t2 })).toEqual(refusal('task_not_linked'))
    expect(r.call('reopen_task', { taskId: r.ids.t3 })).toEqual(refusal('task_not_linked'))
    expect(r.call('add_task', { goalId: r.ids.g1, title: 'x' })).toEqual(refusal('goal_not_linked'))
    expect(r.call('rename_goal', { goalId: r.ids.g1, name: 'x' })).toEqual(
      refusal('goal_not_linked')
    )
    // a bad title on a task the session has no right to is task_not_linked, not title_invalid
    expect(r.call('rename_task', { taskId: r.ids.t2, title: '' })).toEqual(
      refusal('task_not_linked')
    )
    noWrites(r)
  })

  it('refuses a bad value on an allowed target with title_invalid / name_invalid', () => {
    const r = rig()
    for (const title of ['', '   ', 'x'.repeat(201), 'a\nb']) {
      expect(r.call('rename_task', { taskId: r.ids.t2, title })).toEqual(refusal('title_invalid'))
      expect(r.call('add_task', { goalId: r.ids.g1, title })).toEqual(refusal('title_invalid'))
    }
    for (const name of ['', '  ', 'x'.repeat(GOAL_NAME_MAX + 1), 'a\nb']) {
      expect(r.call('rename_goal', { goalId: r.ids.g1, name })).toEqual(refusal('name_invalid'))
    }
    noWrites(r)
  })

  it('a bad title on a task linked elsewhere is task_linked_elsewhere, a bad name on a shared goal is goal_shared', () => {
    const r = rig()
    r.store.link(r.ids.t2, 'b')
    expect(r.call('rename_task', { taskId: r.ids.t2, title: '' })).toEqual(
      refusal('task_linked_elsewhere')
    )
    expect(r.call('rename_goal', { goalId: r.ids.g1, name: '' })).toEqual(refusal('goal_shared'))
    noWrites(r)
  })

  it('a Daily task linked to the session is not listed once the card is in another workspace', () => {
    const r = rig()
    expect(r.call('list_goals', {})).toMatchObject({ text: expect.stringContaining('Daily mine') })
    r.card.ws = 'w2'
    expect(r.call('list_goals', {})).toEqual(success('{"goals":[],"dailyTasks":[]}'))
  })

  it('every worker tool is session_not_live without a live card', () => {
    const r = rig()
    r.card.ws = null
    const calls: [string, unknown][] = [
      [LIST_GOALS, {}],
      [MARK_TASK_DONE, { taskId: r.ids.t1 }],
      [CLOSE_TASK, { taskId: r.ids.t1 }],
      [REOPEN_TASK, { taskId: r.ids.t3 }],
      [RENAME_TASK, { taskId: r.ids.t1, title: 'x' }],
      [ADD_TASK, { goalId: r.ids.g1, title: 'x' }],
      [RENAME_GOAL, { goalId: r.ids.g1, name: 'x' }]
    ]
    for (const [name, args] of calls) {
      expect(r.call(name, args)).toEqual(refusal('session_not_live'))
    }
    noWrites(r)
  })

  it('a worker cannot call a planner tool and a planner cannot call a worker tool', () => {
    const r = rig()
    expect(r.call('list_tasks', {})).toEqual({ kind: 'invalid_params' })
    const planner: Grant = { sessionId: 'p', workspaceId: 'w1', mode: 'planner', goalId: r.ids.g1 }
    for (const [name, args] of [
      ['rename_goal', { goalId: r.ids.g1, name: 'x' }],
      ['close_task', { taskId: r.ids.t1 }],
      ['list_goals', {}]
    ] as const) {
      expect(r.tools.call(name, args, planner)).toEqual({ kind: 'invalid_params' })
    }
    noWrites(r)
  })

  it('a planner call never reads the session workspace seam', () => {
    const r = rig()
    const tools = createMcpTools(
      () => r.store,
      createProposals(() => {}),
      () => {
        throw new Error('the planner must not read the session workspace')
      }
    )
    const planner: Grant = { sessionId: 'p', workspaceId: 'w1', mode: 'planner', goalId: r.ids.g1 }
    expect(tools.call('list_tasks', {}, planner)).toMatchObject({ kind: 'result' })
    const created = tools.call('create_task', { title: 'Plan it' }, planner)
    expect(created).toMatchObject({ kind: 'result' })
    expect(created).not.toMatchObject({ isError: true })
    const split = tools.call(
      'propose_split',
      { groups: [{ taskIds: [r.ids.t1], note: '' }] },
      planner
    )
    expect(split).toMatchObject({ kind: 'result' })
    expect(split).not.toMatchObject({ isError: true })
  })

  it('authority is read at every call on one tools instance: unlink, link, and a card move', () => {
    const r = rig()
    const rename = (title: string): McpToolOutcome =>
      r.call('rename_task', { taskId: r.ids.t2, title })
    expect(rename('One')).toEqual(success('renamed'))
    r.store.unlink(r.ids.t1, 's')
    expect(rename('Two')).toEqual(refusal('task_not_linked'))
    r.store.link(r.ids.t1, 's')
    expect(rename('Three')).toEqual(success('renamed'))
    r.card.ws = 'w2'
    expect(rename('Four')).toEqual(refusal('task_not_linked'))
    r.card.ws = 'w1'
    expect(rename('Five')).toEqual(success('renamed'))
    expect(titleOf(r, r.ids.t2)).toBe('Five')
  })
})
