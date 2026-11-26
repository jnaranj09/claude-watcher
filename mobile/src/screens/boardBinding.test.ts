import { beforeEach, describe, expect, it } from 'vitest'
import type { MainFrame } from '@shared/remote/protocol'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindBoard } from './boardBinding'
import { useBoardStore } from './boardStore'

const card = {
  id: 's1',
  sessionName: 'one',
  projectPath: '/p',
  status: 'Working',
  column: 'working' as const,
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: 't1'
}

function fakeClient(): { client: Parameters<typeof bindBoard>[0]; emit: (f: MainFrame) => void } {
  const listeners = new Set<(f: MainFrame) => void>()
  return {
    client: {
      onFrame: (l) => {
        listeners.add(l)
        return () => listeners.delete(l)
      }
    },
    emit: (f) => listeners.forEach((l) => l(f))
  }
}

describe('bindBoard', () => {
  beforeEach(() => {
    useBoardStore.getState().clear()
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  })

  it('a snapshot and a delta feed the store', () => {
    const { client, emit } = fakeClient()
    const off = bindBoard(client)
    emit({ type: 'state.snapshot', sessions: [card] })
    emit({ type: 'state.delta', delta: { type: 'session.updated', ...card, column: 'idle' } })
    expect(useBoardStore.getState().sessions['s1']?.column).toBe('idle')
    off()
  })

  it('empties the board when a socket starts connecting, so a stale list is never shown as live', () => {
    const { client, emit } = fakeClient()
    const off = bindBoard(client)
    emit({ type: 'state.snapshot', sessions: [card] })
    useConnectionStore.setState({ state: 'noAnswer' })
    expect(Object.keys(useBoardStore.getState().sessions)).toEqual(['s1']) // greyed by the screen, kept
    useConnectionStore.setState({ state: 'connecting' })
    expect(useBoardStore.getState().sessions).toEqual({})
    off()
  })

  it('stops feeding after the unbind', () => {
    const { client, emit } = fakeClient()
    bindBoard(client)()
    emit({ type: 'state.snapshot', sessions: [card] })
    expect(useBoardStore.getState().sessions).toEqual({})
  })
})
