// Device pass D2: a terminal stopped by a caller that is not this window (a phone Archive or
// Delete) is pushed by main (`CH.launchTerminalGone`); the window drops its registry entry, and
// leaves the pane if it was showing it. The desktop's own Archive and Delete clear it themselves.
import { beforeEach, describe, expect, it } from 'vitest'
import { boardStore, selectKeptAliveTerminalIds } from '../stores/boardStore'
import { terminalGone } from './sessionExit'

beforeEach(() => {
  boardStore.setState({
    viewMode: 'focused',
    focusedTerminalId: 'term-1',
    launchedTerminals: {
      'term-1': { label: 'test', workspaceId: 'default', launchedAt: 1 },
      'term-2': { label: 'other', workspaceId: 'default', launchedAt: 2 }
    }
  } as never)
})

describe('terminalGone', () => {
  it('drops the registry entry, so the pane unmounts and the Starting banner goes', () => {
    terminalGone('term-2')
    expect(Object.keys(boardStore.getState().launchedTerminals)).toEqual(['term-1'])
  })

  it('returns to the board and drops the pin when it was the terminal on screen: a pin alone keeps the pane mounted', () => {
    terminalGone('term-1')
    expect(boardStore.getState().viewMode).toBe('board')
    expect(boardStore.getState().focusedTerminalId).toBeNull()
    expect(selectKeptAliveTerminalIds(boardStore.getState())).toEqual(['term-2'])
    expect(boardStore.getState().launchedTerminals['term-1']).toBeUndefined()
  })

  it('leaves the view alone when another terminal is on screen', () => {
    terminalGone('term-2')
    expect(boardStore.getState().viewMode).toBe('focused')
  })

  it('an id the window never registered is a no-op', () => {
    expect(() => terminalGone('nope')).not.toThrow()
    expect(Object.keys(boardStore.getState().launchedTerminals)).toHaveLength(2)
  })
})
