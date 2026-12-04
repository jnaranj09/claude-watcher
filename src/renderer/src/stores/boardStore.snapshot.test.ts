// Reload recovery (spec 2026-11-25 §1): `applyWatchSnapshot` replaces the board with main's cards
// and registers the live terminals the reloaded renderer lost, without touching focus. jsdom `unit`
// project; `now()` injected.
import { describe, it, expect } from 'vitest'
import { createBoardStore, selectFocusedTerminalId } from './boardStore'
import type { WatchSnapshotPayload } from '../../../shared/ipc/contract'
import { watchUpdated } from '../../../__fixtures__/watchEvents'
import { FIXED_NOW } from '../test/boardStoreFixtures'

function card(id: string, workspaceId = 'default'): WatchSnapshotPayload['sessions'][number] {
  const event: Record<string, unknown> = {
    ...watchUpdated(1, id, 'working', 100, { workspaceId }).event
  }
  delete event['type']
  return event as WatchSnapshotPayload['sessions'][number]
}

describe('boardStore.applyWatchSnapshot', () => {
  it('replaces the board with the snapshot cards and clears the cold-load skeleton', () => {
    const store = createBoardStore({ now: () => FIXED_NOW })
    store.getState().applyWatchEvent(watchUpdated(1, 'old', 'idle', 1))
    store.getState().applyWatchSnapshot({ sessions: [card('a'), card('b')], terminals: [] })
    expect(Object.keys(store.getState().sessionsById).sort()).toEqual(['a', 'b'])
    expect(store.getState().coldLoaded).toBe(true)
  })

  it('registers each missing terminal with its label, workspace and session binding', () => {
    const store = createBoardStore({ now: () => FIXED_NOW })
    store.getState().applyWatchSnapshot({
      sessions: [card('s1', 'w2')],
      terminals: [
        { terminalId: 't1', sessionId: 's1', label: 'web', workspaceId: 'w2' },
        { terminalId: 't2', sessionId: null, label: 'api', workspaceId: 'default' }
      ]
    })
    const s = store.getState()
    expect(s.launchedTerminals['t1']).toEqual({
      terminalId: 't1',
      launchedAt: FIXED_NOW,
      label: 'web',
      workspaceId: 'w2'
    })
    expect(s.launchedTerminals['t2']?.label).toBe('api')
    expect(s.terminalIdBySessionId).toEqual({ s1: 't1' })
  })

  it('keeps a terminal that is already registered as it is (no restamp)', () => {
    let at = 1000
    const store = createBoardStore({ now: () => at })
    store.getState().registerLaunchedTerminal('t1', 'kept', 'default')
    at = 2000
    store.getState().applyWatchSnapshot({
      sessions: [],
      terminals: [{ terminalId: 't1', sessionId: null, label: 'other', workspaceId: 'w9' }]
    })
    expect(store.getState().launchedTerminals['t1']).toMatchObject({
      launchedAt: 1000,
      label: 'kept',
      workspaceId: 'default'
    })
  })

  it('leaves focus, the view and the selection of a surviving card unchanged', () => {
    const store = createBoardStore({ now: () => FIXED_NOW })
    store.getState().applyWatchSnapshot({
      sessions: [card('a')],
      terminals: [{ terminalId: 't1', sessionId: 'a', label: 'web', workspaceId: 'default' }]
    })
    store.getState().openLaunchedTerminal('t1', 'web', 'default')
    store.getState().setSelected('a')
    const before = store.getState()
    store.getState().applyWatchSnapshot({
      sessions: [card('a')],
      terminals: [{ terminalId: 't1', sessionId: 'a', label: 'web', workspaceId: 'default' }]
    })
    const after = store.getState()
    expect(selectFocusedTerminalId(after)).toBe('t1')
    expect(after.viewMode).toBe(before.viewMode)
    expect(after.selectedId).toBe('a')
  })

  it('drops the selection and the acknowledge of a card the snapshot no longer holds', () => {
    const store = createBoardStore({ now: () => FIXED_NOW })
    store.getState().applyWatchSnapshot({ sessions: [card('a')], terminals: [] })
    store.getState().setSelected('a')
    store.getState().acknowledge('a')
    expect(store.getState().acknowledgedById['a']).toBe(FIXED_NOW)
    store.getState().applyWatchSnapshot({ sessions: [], terminals: [] })
    expect(store.getState().selectedId).toBeNull()
    expect(store.getState().acknowledgedById).toEqual({})
  })

  it('keeps a registered terminal the snapshot does not list (a plain shell, a launch that raced it)', () => {
    const store = createBoardStore({ now: () => FIXED_NOW })
    store.getState().registerLaunchedTerminal('raced', 'late', 'default')
    store.getState().applyWatchSnapshot({
      sessions: [],
      terminals: [{ terminalId: 't1', sessionId: null, label: 'web', workspaceId: 'default' }]
    })
    expect(Object.keys(store.getState().launchedTerminals).sort()).toEqual(['raced', 't1'])
  })
})
