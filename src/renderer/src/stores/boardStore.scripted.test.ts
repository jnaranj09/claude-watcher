// Scripted sessions (ADR 0005, F18 Task 9): the board's projection keeps the delta's `scripted`,
// so the card can draw its band; a plain delta projects no key (absent is the one "off" form).
import { describe, it, expect } from 'vitest'
import { createBoardStore } from './boardStore'
import { watchUpdated } from '../../../__fixtures__/watchEvents'
import { FIXED_NOW } from '../test/boardStoreFixtures'

describe('boardStore: the scripted flag', () => {
  it('a scripted delta projects scripted: true onto the board session', () => {
    const store = createBoardStore({ now: () => FIXED_NOW })
    store.getState().applyWatchEvent(watchUpdated(1, 'a', 'idle', 1, { scripted: true }))
    expect(store.getState().sessionsById['a']).toMatchObject({ scripted: true })
  })

  it('a plain delta projects no scripted key', () => {
    const store = createBoardStore({ now: () => FIXED_NOW })
    store.getState().applyWatchEvent(watchUpdated(1, 'a', 'idle', 1))
    expect(store.getState().sessionsById['a']).not.toHaveProperty('scripted')
  })
})
