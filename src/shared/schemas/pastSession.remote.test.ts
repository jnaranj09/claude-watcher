import { describe, expect, it } from 'vitest'
import {
  PastListBodySchema,
  PastListOutputSchema,
  PastOpenBodySchema,
  RemotePastSessionSchema
} from './pastSession'

const wire = {
  id: 'abc',
  name: 'Fix login',
  cwd: '/home/x/app',
  endedAt: 1000,
  tagIds: [],
  launchedAt: 1
}

describe('phone Past-session wire schemas', () => {
  it('a full PastSession record is refused (extra keys)', () => {
    const full = { ...wire, workspaceId: 'w1', tagIds: [], launchedAt: 1 }
    expect(RemotePastSessionSchema.safeParse(full).success).toBe(false)
  })

  it('{id,name,cwd,endedAt,tagIds,launchedAt} passes', () => {
    expect(RemotePastSessionSchema.safeParse(wire).success).toBe(true)
  })

  it('the list output holds only wire records', () => {
    expect(PastListOutputSchema.safeParse({ sessions: [wire] }).success).toBe(true)
    expect(
      PastListOutputSchema.safeParse({ sessions: [{ ...wire, workspaceId: 'w1' }] }).success
    ).toBe(false)
  })

  it('the list body refuses a missing workspaceId', () => {
    expect(PastListBodySchema.safeParse({}).success).toBe(false)
  })

  it.each([{ id: '' }, { id: 'x', cwd: '/' }])('the open body refuses %j', (body) => {
    expect(PastOpenBodySchema.safeParse(body).success).toBe(false)
  })

  it('the open body accepts an id alone', () => {
    expect(PastOpenBodySchema.safeParse({ id: 'x' }).success).toBe(true)
  })
})
