// Scripted sessions (F18): the phone's card carries `scripted` (absent = off), protocol 8.
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, RemoteSessionSchema } from './protocol'

const card = {
  id: 'session-1',
  sessionName: 'name',
  projectPath: '/tmp/project',
  status: 'WaitingForInput',
  column: 'needs-you',
  enteredColumnAt: 1,
  pid: 2,
  workspaceId: 'default',
  tagIds: [],
  terminalId: 'terminal-1'
}

describe('the phone card and `scripted`', () => {
  it('parses a card without it', () => {
    expect(RemoteSessionSchema.safeParse(card).success).toBe(true)
  })

  it('parses a card that carries it', () => {
    expect(RemoteSessionSchema.safeParse({ ...card, scripted: true }).data?.scripted).toBe(true)
  })

  it.each([false, 'true', null])('refuses scripted: %s', (scripted) => {
    expect(RemoteSessionSchema.safeParse({ ...card, scripted }).success).toBe(false)
  })

  it('is protocol 8 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(8)
  })
})
