// Mutation survivors of the tag, Past-session, API and wire schemas: each case names the fault.
import { describe, expect, it } from 'vitest'
import { ApiSessionRemovedSchema } from './api'
import { CLAUDE_SESSION_ID_PATTERN, PastSessionMemorySchema } from './pastSession'
import { TagSaveSchema } from './tag'
import { MainFrameSchema } from '../remote/protocol'

describe('TagSaveSchema', () => {
  const body = { name: 'prod', color: 'red', workspaceId: null }
  it('takes no id for a create and keeps one for an update', () => {
    expect(TagSaveSchema.safeParse(body).success).toBe(true)
    const r = TagSaveSchema.safeParse({ ...body, id: 't1' })
    expect(r.success && r.data.id).toBe('t1')
    expect(TagSaveSchema.safeParse({ ...body, id: '' }).success).toBe(false)
  })
})

describe('CLAUDE_SESSION_ID_PATTERN', () => {
  const id = '0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f'
  it('takes the whole id, in either case, and nothing around it', () => {
    expect(CLAUDE_SESSION_ID_PATTERN.test(id)).toBe(true)
    expect(CLAUDE_SESSION_ID_PATTERN.test(id.toUpperCase())).toBe(true)
    expect(CLAUDE_SESSION_ID_PATTERN.test(`x${id}`)).toBe(false)
    expect(CLAUDE_SESSION_ID_PATTERN.test(`${id}x`)).toBe(false)
  })
})

describe('PastSessionMemorySchema state', () => {
  it.each(['saving', 'saved', 'nothing', 'failed', 'off'])('accepts %s', (state) => {
    expect(PastSessionMemorySchema.safeParse({ state }).success).toBe(true)
  })
  it('refuses an empty or unknown state', () => {
    expect(PastSessionMemorySchema.safeParse({ state: '' }).success).toBe(false)
    expect(PastSessionMemorySchema.safeParse({ state: 'done' }).success).toBe(false)
  })
})

describe('ApiSessionRemovedSchema', () => {
  it('takes any non-empty id, not only a one-character one', () => {
    expect(ApiSessionRemovedSchema.safeParse({ id: 'session-123' }).success).toBe(true)
    expect(ApiSessionRemovedSchema.safeParse({ id: '' }).success).toBe(false)
  })
})

describe('terminal.sizeOwner frame', () => {
  const frame = { type: 'terminal.sizeOwner', terminalId: 't1', cols: 80, rows: 24 }
  it.each(['desktop', 'phone'])('accepts owner %s', (owner) => {
    expect(MainFrameSchema.safeParse({ ...frame, owner }).success).toBe(true)
  })
  it('refuses an empty or unknown owner', () => {
    expect(MainFrameSchema.safeParse({ ...frame, owner: '' }).success).toBe(false)
    expect(MainFrameSchema.safeParse({ ...frame, owner: 'tablet' }).success).toBe(false)
  })
})
