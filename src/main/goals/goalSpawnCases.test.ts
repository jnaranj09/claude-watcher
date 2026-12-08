// What each spawn case of `goalSpawnExtras` hands a session: every non-planner spawn with the goals
// MCP gets the server, only `mark_task_done` is ever pre-allowed, and a Reopen revokes the
// previous id's token first (spec 2026-12-07 goal session authority, "Spawn").
import { describe, it, expect, vi } from 'vitest'
import { createGoalsStore, type GoalsStore } from '../persistence/goals'
import { goalSpawnExtras, type GoalLaunch, type GoalMcpSpawn } from './goalLaunch'
import { createGoalTokens, type GoalTokens } from './mcp/goalTokens'
import { createPastSessionsStore } from '../persistence/pastSessions'
import { pastTasksMarkDone } from '../persistence/pastSessionRecord'
import { recordRemoval } from '../window/goalWiring'

function seed(): { store: GoalsStore; t1: string; t2: string } {
  let n = 0
  const store = createGoalsStore({ newId: () => `id${++n}`, now: () => 1 })
  const goalId = store.saveGoal({ workspaceId: 'w1', name: 'Ship v2' }, '/work').saved.id
  const t1 = store.saveTask({ workspaceId: 'w1', goalId, title: 'Write the spec' }).saved.id
  const t2 = store.saveTask({ workspaceId: 'w1', goalId, title: 'Cut the release' }).saved.id
  return { store, t1, t2 }
}

function mcp(over: Partial<GoalMcpSpawn> = {}): GoalMcpSpawn & {
  tokens: GoalTokens
  written: { sessionId: string; token: string; url: string }[]
} {
  const written: { sessionId: string; token: string; url: string }[] = []
  return {
    written,
    hookListening: () => true,
    configs: {
      write: (sessionId, token, url) => {
        written.push({ sessionId, token, url })
        return `/cfg/${sessionId}.json`
      },
      remove: () => {}
    },
    url: 'http://127.0.0.1:29279/mcp/goals',
    pastTasksMarkDone: () => false,
    log: () => {},
    ...over,
    tokens: createGoalTokens()
  }
}

const noMcp = (store: GoalsStore): Parameters<typeof goalSpawnExtras>[0] => ({
  store,
  mcp: null,
  sessionName: () => null
})

const worker = (taskIds: string[], markDone = true): GoalLaunch => ({
  kind: 'worker',
  taskIds,
  markDone
})

describe('goalSpawnExtras — the spawn cases', () => {
  const ALLOWED = 'mcp__claude-watcher__mark_task_done'
  const TOOLS_LINE = 'call mark_task_done with its id'
  const run = (
    m: GoalMcpSpawn,
    store: GoalsStore,
    id: string,
    launch: GoalLaunch | null,
    resume: boolean,
    previous: string | null
  ): ReturnType<typeof goalSpawnExtras> =>
    goalSpawnExtras({ store, mcp: m, sessionName: () => null }, id, launch, resume, previous)

  it('a plain fresh launch with the goals MCP gets a server and nothing else', () => {
    const { store, t1 } = seed()
    store.linkMany([t1], 'other')
    const m = mcp()
    expect(run(m, store, 'sess-1', null, false, null)).toEqual({
      appendPrompt: null,
      mcpConfigPath: '/cfg/sess-1.json',
      allowedTools: null,
      taskIds: []
    })
    expect(m.tokens.resolve(m.written[0]?.token ?? '')).toEqual({
      sessionId: 'sess-1',
      mode: 'worker'
    })
    expect(m.tokens.markDoneFor('sess-1')).toBe(false)
  })

  it('a plain Reopen revokes the previous token, removes its config, carries nothing', () => {
    const { store, t1 } = seed()
    store.linkMany([t1], 'sess-1')
    const removed: string[] = []
    const m = mcp({ configs: { write: () => '/cfg/x.json', remove: (id) => removed.push(id) } })
    const old = m.tokens.mint({ sessionId: 'sess-1', mode: 'worker' })
    const extras = run(m, store, 'sess-2', null, false, 'sess-1')
    expect(m.tokens.resolve(old)).toBeNull()
    expect(removed).toEqual(['sess-1'])
    expect(extras.appendPrompt).toBeNull()
    expect(extras.taskIds).toEqual([])
    expect(extras.allowedTools).toBeNull()
    expect(extras.mcpConfigPath).toBe('/cfg/x.json')
  })

  it('a Reopen revokes the previous id goals token and removes its config, before the mint', () => {
    const { store, t1 } = seed()
    const order: string[] = []
    const m = mcp({
      configs: {
        write: () => (order.push('write'), '/cfg/n.json'),
        remove: (id) => void order.push(`remove ${id}`)
      }
    })
    const old = m.tokens.mint({ sessionId: 'sess-1', mode: 'worker' })
    run(m, store, 'sess-2', worker([t1]), false, 'sess-1')
    expect(order).toEqual(['remove sess-1', 'write'])
    expect(m.tokens.resolve(old)).toBeNull()
  })

  it('a planner Reopen revokes the previous id token and removes its config, before the new write', () => {
    const { store } = seed()
    const goalId = store.view().goals[0]?.id ?? ''
    const order: string[] = []
    const m = mcp({
      configs: {
        write: () => (order.push('write'), '/cfg/p2.json'),
        remove: (id) => void order.push(`remove ${id}`)
      }
    })
    const old = m.tokens.mint({ sessionId: 'p1', workspaceId: 'w1', mode: 'planner', goalId })
    const extras = run(m, store, 'p2', { kind: 'planner', goalId }, false, 'p1')
    expect(order).toEqual(['remove p1', 'write'])
    expect(m.tokens.resolve(old)).toBeNull()
    expect(extras.mcpConfigPath).toBe('/cfg/p2.json')
  })

  it('a fresh launch is never pre-allowed, even when the id was noted before (resume guard)', () => {
    const { store } = seed()
    const m = mcp({ pastTasksMarkDone: () => true })
    m.tokens.noteMarkDone('sess-1')
    expect(run(m, store, 'sess-1', null, false, null).allowedTools).toBeNull()
  })

  it('a worker Reopen carries open tasks, block with the tools line, mark_task_done allowed', () => {
    const { store, t1, t2 } = seed()
    run(mcp(), store, 'sess-1', worker([t1, t2]), false, null)
    store.setTaskStatus(t2, 'done', 'operator')
    const m = mcp()
    const extras = run(m, store, 'sess-2', worker([t1, t2]), false, 'sess-1')
    expect(extras.taskIds).toEqual([t1])
    expect(extras.appendPrompt).toContain(TOOLS_LINE)
    expect(extras.allowedTools).toBe(ALLOWED)
    expect(m.tokens.markDoneFor('sess-2')).toBe(true)
  })

  it('a resume-terminal Reopen (previous id equals the id) revokes then mints', () => {
    const { store, t1 } = seed()
    store.linkMany([t1], 'sess-1')
    const order: string[] = []
    const m = mcp({
      configs: {
        write: () => (order.push('write'), '/cfg/sess-1.json'),
        remove: (id) => void order.push(`remove ${id}`)
      },
      pastTasksMarkDone: () => true
    })
    const old = m.tokens.mint({ sessionId: 'sess-1', mode: 'worker' })
    const extras = run(m, store, 'sess-1', null, true, 'sess-1')
    expect(order).toEqual(['remove sess-1', 'write'])
    expect(m.tokens.resolve(old)).toBeNull()
    expect(m.tokens.markDoneFor('sess-1')).toBe(true)
    expect(extras.mcpConfigPath).toBe('/cfg/sess-1.json')
    expect(extras.allowedTools).toBe(ALLOWED)
  })

  it('a resume with markDoneFor is pre-allowed; one with only the past flag too', () => {
    const { store, t1 } = seed()
    store.linkMany([t1], 'sess-1')
    const live = mcp()
    live.tokens.noteMarkDone('sess-1')
    expect(run(live, store, 'sess-1', null, true, null).allowedTools).toBe(ALLOWED)
    const past = mcp({ pastTasksMarkDone: () => true })
    const extras = run(past, store, 'sess-1', null, true, null)
    expect(extras.allowedTools).toBe(ALLOWED)
    expect(extras.appendPrompt).toContain(TOOLS_LINE)
    expect(extras.taskIds).toEqual([t1])
  })

  it('a resumed planner is a plain session: server, no block, nothing pre-allowed', () => {
    const { store } = seed()
    const goalId = store.view().goals[0]?.id ?? ''
    store.notePlanner('sess-p', goalId)
    const m = mcp()
    expect(run(m, store, 'sess-p', null, true, null)).toEqual({
      appendPrompt: null,
      mcpConfigPath: '/cfg/sess-p.json',
      allowedTools: null,
      taskIds: []
    })
  })

  it('an old tasksMarkDone record pre-allows mark_task_done only', () => {
    const { store, t1 } = seed()
    store.linkMany([t1], 'sess-1')
    const extras = run(mcp({ pastTasksMarkDone: () => true }), store, 'sess-1', null, true, null)
    expect(extras.allowedTools).toBe(ALLOWED)
    expect(extras.allowedTools).not.toContain(',')
  })

  it('mcp null: the block without the tools line, no server, no flags', () => {
    const { store, t1 } = seed()
    store.linkMany([t1], 'sess-1')
    const extras = goalSpawnExtras(noMcp(store), 'sess-1', null, true, 'sess-1')
    expect(extras.appendPrompt).toContain(t1)
    expect(extras.appendPrompt).not.toContain('mark_task_done')
    expect([extras.mcpConfigPath, extras.allowedTools]).toEqual([null, null])
  })

  it('hook port not ours: a plain launch gets nothing and no token', () => {
    const { store } = seed()
    const m = mcp({ hookListening: () => false })
    expect(run(m, store, 'sess-1', null, false, null).mcpConfigPath).toBeNull()
    expect(m.written).toEqual([])
  })

  it('a refused config write on a pre-allowed launch: no flags, noteMarkDone not called', () => {
    const { store, t1 } = seed()
    const m = mcp({ configs: { write: () => null, remove: () => {} } })
    const note = vi.spyOn(m.tokens, 'noteMarkDone')
    const extras = run(m, store, 'sess-1', worker([t1]), false, null)
    expect([extras.mcpConfigPath, extras.allowedTools]).toEqual([null, null])
    expect(extras.appendPrompt).not.toContain('mark_task_done')
    expect(note).not.toHaveBeenCalled()
  })

  it('noteMarkDone is called only when the tool is pre-allowed and the config was written', () => {
    const { store, t1 } = seed()
    const calls = (launch: GoalLaunch | null, resume: boolean, over = {}): number => {
      const m = mcp(over)
      const note = vi.spyOn(m.tokens, 'noteMarkDone')
      run(m, store, 'sess-n', launch, resume, null)
      return note.mock.calls.length
    }
    expect(calls(worker([t1]), false)).toBe(1)
    expect(calls(worker([t1], false), false)).toBe(0)
    expect(calls(null, false)).toBe(0)
    expect(calls(worker([t1]), false, { hookListening: () => false })).toBe(0)
  })

  it('a switch-off session archived and resumed after a restart has no goals tool in --allowedTools', () => {
    const { store, t1 } = seed()
    const first = mcp()
    run(first, store, 'sess-1', worker([t1], false), false, null)
    const past = createPastSessionsStore()
    recordRemoval({ pastSessions: past, tokens: first.tokens, now: () => 5 }, 'archive', 'sess-1', {
      id: 'sess-1',
      status: 'WaitingForInput',
      projectPath: '/work',
      pid: 1,
      sessionName: 'x',
      workspaceId: 'w1',
      tagIds: [],
      templateId: null,
      launchedAt: 1,
      latestMessage: '',
      pendingToolInput: '',
      pendingToolDetail: ''
    })
    const restarted = mcp({ pastTasksMarkDone: (id) => pastTasksMarkDone(past, id) })
    const extras = run(restarted, store, 'sess-1', null, true, null)
    expect(extras.allowedTools).toBeNull()
    expect(extras.mcpConfigPath).toBe('/cfg/sess-1.json')
  })
})
