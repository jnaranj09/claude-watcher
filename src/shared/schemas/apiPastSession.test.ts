// `ApiPastSessionSchema` — the wire record of `GET /v1/past-sessions` is state only and strict: a
// field the command does not pick (the transcript path, memory, the live flag) fails the response
// closed, and an id must be non-empty.
import { describe, expect, it } from 'vitest'
import { ApiPastSessionListSchema, ApiPastSessionSchema } from './api'

const ITEM = {
  id: 'bbbbbbbb-0000-4000-8000-000000000001',
  sessionName: 'ticket work',
  projectPath: '/work/proj',
  workspaceId: 'default',
  tagIds: ['t1'],
  launchedAt: 1,
  endedAt: 2
}

describe('ApiPastSessionSchema', () => {
  it('accepts the seven picked fields', () => {
    expect(ApiPastSessionSchema.parse(ITEM)).toEqual(ITEM)
  })

  it.each(['transcriptPath', 'memory', 'live', 'name', 'cwd'])('refuses an extra %s key', (key) => {
    expect(ApiPastSessionSchema.safeParse({ ...ITEM, [key]: 'x' }).success).toBe(false)
  })

  it.each(['id', 'workspaceId'])('refuses an empty %s', (key) => {
    expect(ApiPastSessionSchema.safeParse({ ...ITEM, [key]: '' }).success).toBe(false)
  })

  it('a list with one bad member fails as a whole', () => {
    expect(ApiPastSessionListSchema.safeParse([ITEM, { ...ITEM, live: true }]).success).toBe(false)
  })
})
