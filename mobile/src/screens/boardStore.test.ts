import { beforeEach, describe, expect, it } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import { selectByTerminal, selectColumn, useBoardStore } from './boardStore'

function card(over: Partial<RemoteSession> & { id: string }): RemoteSession {
  return {
    sessionName: over.id,
    projectPath: '/p',
    status: 'Working',
    column: 'working',
    enteredColumnAt: 1,
    pid: 1,
    workspaceId: 'w1',
    tagIds: [],
    terminalId: `t-${over.id}`,
    ...over
  }
}

beforeEach(() => useBoardStore.getState().clear())

describe('the board store', () => {
  it('a snapshot replaces every card', () => {
    const { applySnapshot } = useBoardStore.getState()
    applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    applySnapshot([card({ id: 'c' })])
    expect(Object.keys(useBoardStore.getState().sessions)).toEqual(['c'])
  })

  it('a session.updated delta adds or replaces a card, without its type field', () => {
    const { applySnapshot, applyDelta } = useBoardStore.getState()
    applySnapshot([card({ id: 'a' })])
    applyDelta({
      type: 'session.updated',
      ...card({ id: 'a', column: 'needs-you', status: 'NeedsPermission' })
    })
    applyDelta({ type: 'session.updated', ...card({ id: 'b' }) })
    const { sessions } = useBoardStore.getState()
    expect(sessions['a']?.column).toBe('needs-you')
    expect(sessions['b']).toBeDefined()
    expect('type' in (sessions['a'] ?? {})).toBe(false)
  })

  it('a session.removed delta drops the card by its session id', () => {
    const { applySnapshot, applyDelta } = useBoardStore.getState()
    applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    applyDelta({ type: 'session.removed', id: 'a', sessionName: 'a', projectPath: '/p' })
    expect(Object.keys(useBoardStore.getState().sessions)).toEqual(['b'])
  })

  it('clear empties the board', () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    useBoardStore.getState().clear()
    expect(useBoardStore.getState().sessions).toEqual({})
  })
})

describe('selectors', () => {
  const sessions = Object.fromEntries(
    [
      card({ id: 'old', column: 'needs-you', enteredColumnAt: 10 }),
      card({ id: 'new', column: 'needs-you', enteredColumnAt: 20 }),
      card({ id: 'other', column: 'needs-you', workspaceId: 'w2', enteredColumnAt: 30 }),
      card({ id: 'busy', column: 'working' })
    ].map((s) => [s.id, s])
  )

  it('lists one column of one workspace, newest first', () => {
    expect(selectColumn(sessions, 'needs-you', 'w1').map((s) => s.id)).toEqual(['new', 'old'])
  })

  it('a null workspace means every workspace', () => {
    expect(selectColumn(sessions, 'needs-you', null)).toHaveLength(3)
  })

  it('finds a card by its terminal', () => {
    expect(selectByTerminal(sessions, 't-busy')?.id).toBe('busy')
    expect(selectByTerminal(sessions, 'nope')).toBeUndefined()
  })
})
