// The switcher dot shows the top status of the OTHER workspaces only; the sheet's pills count each
// workspace by status.
import { describe, expect, it } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import { countsByWorkspace, countsOf, elsewhereStatus } from './workspaceCounts'

const card = (id: string, workspaceId: string, column: RemoteSession['column']): RemoteSession => ({
  id,
  sessionName: id,
  projectPath: '/p',
  status: column === 'idle' ? 'Idle' : 'Working',
  column,
  enteredColumnAt: 1,
  pid: 1,
  workspaceId,
  tagIds: [],
  terminalId: `t-${id}`
})

const board = (...cards: RemoteSession[]): Record<string, RemoteSession> =>
  Object.fromEntries(cards.map((c) => [c.id, c]))

describe('countsByWorkspace', () => {
  it('counts each workspace by status', () => {
    const by = countsByWorkspace(
      board(card('a', 'w1', 'needs-you'), card('b', 'w1', 'working'), card('c', 'w2', 'idle'))
    )
    expect(countsOf(by, 'w1')).toEqual({ needs: 1, working: 1, idle: 0 })
    expect(countsOf(by, 'w2')).toEqual({ needs: 0, working: 0, idle: 1 })
    expect(countsOf(by, 'empty')).toEqual({ needs: 0, working: 0, idle: 0 })
  })
})

describe('elsewhereStatus', () => {
  const dot = (shown: string | null, ...cards: RemoteSession[]): string | null =>
    elsewhereStatus(countsByWorkspace(board(...cards)), shown)

  it('is Needs you when another workspace has a card that needs you', () => {
    expect(dot('w1', card('a', 'w2', 'idle'), card('b', 'w3', 'needs-you'))).toBe('needs')
  })
  it('is Working when nothing elsewhere needs you but something works', () => {
    expect(dot('w1', card('a', 'w2', 'idle'), card('b', 'w2', 'working'))).toBe('working')
  })
  it('is Idle when the other workspaces hold only idle cards', () => {
    expect(dot('w1', card('a', 'w2', 'idle'))).toBe('idle')
  })
  it('is none when every card is in the workspace on screen', () => {
    expect(dot('w1', card('a', 'w1', 'needs-you'), card('b', 'w1', 'working'))).toBeNull()
  })
  it('never counts the workspace on screen', () => {
    expect(dot('w1', card('a', 'w1', 'needs-you'), card('b', 'w2', 'idle'))).toBe('idle')
  })
  it('is none while no workspace is on screen (the list shows every card)', () => {
    expect(dot(null, card('a', 'w2', 'needs-you'))).toBeNull()
  })
})
