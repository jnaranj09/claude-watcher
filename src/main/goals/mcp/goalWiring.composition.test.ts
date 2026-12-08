// The seam `index.ts` hands `createMcpTools`: the REAL `liveSessionMeta` over a board, the goals
// store and the tools together (spec 2026-12-07, Tests). A card moved to another workspace changes
// the answer of the very next call; moved back, it works again. The board here is a minimal
// `{ sessionOf }` whose session's workspace the test changes between calls.
import { describe, it, expect } from 'vitest'
import { createGoalsStore } from '../../persistence/goals'
import { liveCardWorkspace, liveSessionMeta } from '../../memory/memoryLaunch'
import { createProposals } from '../proposals'
import { createMcpTools } from './mcpTools'
import type { Grant } from './goalTokens'
import type { Session } from '../../../shared/schemas/session'

const grant: Grant = { sessionId: 's1', mode: 'worker' }

describe('goals tools over the live board seam', () => {
  it('a card moved w1 -> w2 -> w1 refuses and then allows rename_task, and a gone card is session_not_live', () => {
    let n = 0
    const store = createGoalsStore({ newId: () => `id${++n}`, now: () => 5 })
    const goalId = store.saveGoal({ workspaceId: 'w1', name: 'Ship v2' }, '/work').saved.id
    const taskId = store.saveTask({ workspaceId: 'w1', goalId, title: 'Write the spec' }).saved.id
    store.linkMany([taskId], 's1')

    const base = {
      id: 's1',
      status: 'Working',
      projectPath: '/work',
      pid: 1,
      sessionName: 'build',
      workspaceId: 'w1',
      tagIds: [],
      templateId: null
    } satisfies Session
    let card: Session | undefined = base
    // The same call shape as `index.ts`'s `sessionMeta`.
    const sessionMeta = liveSessionMeta({
      boards: () => [{ sessionOf: (id) => (id === 's1' ? card : undefined) }],
      tasksForSession: (id) => store.tasksForSession(id)
    })
    const tools = createMcpTools(
      () => store,
      createProposals(() => {}),
      liveCardWorkspace(sessionMeta)
    )
    const rename = (title: string): unknown => tools.call('rename_task', { taskId, title }, grant)
    const ok = { kind: 'result', text: 'renamed', isError: false }
    const notLinked = { kind: 'result', text: 'task_not_linked', isError: true }

    expect(rename('One')).toEqual(ok)
    card = { ...base, workspaceId: 'w2' }
    expect(rename('Two')).toMatchObject(notLinked)
    card = { ...base, workspaceId: 'w1' }
    expect(rename('Three')).toEqual(ok)
    expect(store.view().tasks.find((t) => t.id === taskId)?.title).toBe('Three')
    card = undefined
    expect(rename('Four')).toMatchObject({ text: 'session_not_live', isError: true })
    expect(store.view().tasks.find((t) => t.id === taskId)?.title).toBe('Three')
  })
})
