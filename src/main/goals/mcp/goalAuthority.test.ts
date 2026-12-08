// The authority rules over a hand-built view (spec 2026-12-07, Authority).
import { describe, it, expect } from 'vitest'
import { canTouchGoal, canTouchTask, isLinkedHere, sessionGoalIds } from './goalAuthority'
import {
  GoalSchema,
  TaskSchema,
  type Goal,
  type GoalsView,
  type Task
} from '../../../shared/schemas/goal'

const ME = 's'

const goal = (id: string, workspaceId = 'w1', memorySessionIds: string[] = []): Goal =>
  GoalSchema.parse({ id, workspaceId, name: id, createdAt: 1, memorySessionIds })

const task = (id: string, over: Partial<Task> = {}): Task =>
  TaskSchema.parse({
    id,
    workspaceId: 'w1',
    goalId: 'g1',
    title: id,
    status: 'open',
    sessionIds: [],
    createdAt: 1,
    doneAt: null,
    doneBy: null,
    originSessionId: null,
    touchedBy: [],
    ...over
  })

const view = (goals: Goal[], tasks: Task[]): Pick<GoalsView, 'goals' | 'tasks'> => ({
  goals,
  tasks
})

describe('goal authority', () => {
  it('a linked task is touchable, and its goal is one the session works on', () => {
    const v = view([goal('g1')], [task('t1', { sessionIds: [ME] })])
    expect(sessionGoalIds(v, ME, 'w1')).toEqual(new Set(['g1']))
    expect(canTouchTask(v, ME, 'w1', task('t1', { sessionIds: [ME] }))).toBe(true)
    expect(canTouchGoal(v, ME, 'w1', goal('g1'))).toBe(true)
  })

  it('a sibling task of a member goal is touchable without a link', () => {
    const sibling = task('t2')
    const v = view([goal('g1')], [task('t1', { sessionIds: [ME] }), sibling])
    expect(canTouchTask(v, ME, 'w1', sibling)).toBe(true)
  })

  it('a done linked task keeps the session a member of its goal', () => {
    const v = view([goal('g1')], [task('t1', { sessionIds: [ME], status: 'done' })])
    expect(sessionGoalIds(v, ME, 'w1')).toEqual(new Set(['g1']))
    expect(canTouchGoal(v, ME, 'w1', goal('g1'))).toBe(true)
  })

  it('a Daily task is touchable only when linked, and gives no goal', () => {
    const mine = task('d1', { goalId: null, sessionIds: [ME] })
    const theirs = task('d2', { goalId: null, sessionIds: ['b'] })
    const v = view([goal('g1')], [mine, theirs])
    expect(canTouchTask(v, ME, 'w1', mine)).toBe(true)
    expect(canTouchTask(v, ME, 'w1', theirs)).toBe(false)
    expect(sessionGoalIds(v, ME, 'w1').size).toBe(0)
  })

  it('a task or goal in the other workspace is never touchable', () => {
    const other = task('t9', { workspaceId: 'w2', goalId: 'g2', sessionIds: [ME] })
    const v = view([goal('g1'), goal('g2', 'w2')], [task('t1', { sessionIds: [ME] }), other])
    expect(canTouchTask(v, ME, 'w1', other)).toBe(false)
    expect(canTouchGoal(v, ME, 'w1', goal('g2', 'w2'))).toBe(false)
    expect(sessionGoalIds(v, ME, 'w1')).toEqual(new Set(['g1']))
    expect(sessionGoalIds(v, ME, 'w2')).toEqual(new Set(['g2']))
  })

  it('memory, touch and origin alone give no right', () => {
    const t = task('t1', {
      originSessionId: ME,
      touchedBy: [{ sessionId: ME, at: 1 }]
    })
    const v = view([goal('g1', 'w1', [ME])], [t])
    expect(sessionGoalIds(v, ME, 'w1').size).toBe(0)
    expect(canTouchTask(v, ME, 'w1', t)).toBe(false)
    expect(canTouchGoal(v, ME, 'w1', goal('g1', 'w1', [ME]))).toBe(false)
  })

  it('isLinkedHere needs the link and the card workspace together', () => {
    const t = task('t1', { sessionIds: [ME] })
    expect(isLinkedHere(t, ME, 'w1')).toBe(true)
    expect(isLinkedHere(t, ME, 'w2')).toBe(false)
    expect(isLinkedHere(t, 'other', 'w1')).toBe(false)
    expect(isLinkedHere(task('t2', { workspaceId: 'w2', sessionIds: [ME] }), ME, 'w1')).toBe(false)
  })

  it('a linked task whose goal sits in another workspace gives the session no goal', () => {
    // A hand-built view the store never makes: t1 (w1, linked to ME) points at g2, a goal of w2.
    const v = view([goal('g2', 'w2')], [task('t1', { goalId: 'g2', sessionIds: [ME] })])
    expect(sessionGoalIds(v, ME, 'w1')).toEqual(new Set())
    expect(canTouchGoal(v, ME, 'w1', goal('g2', 'w2'))).toBe(false)
  })
})
