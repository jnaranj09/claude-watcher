// Invariant I25 of the phone Chat view (spec 2026-12-16 "Invariants", "Phone" Mode; D26): modes per
// terminal, kept for the app's life. `terminal` on t1, back to the list, reopen t1 → `terminal`; t2 →
// `chat` (the default since F22); a notification route to t1 → `chat`; a double tap on the same
// segment changes nothing. A new table beside `navStore.test.ts` (an existing test stays as it is).
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { beforeEach, describe, expect, it } from 'vitest'
import { parseTerminalLink, useNavStore } from './navStore'

const nav = (): ReturnType<typeof useNavStore.getState> => useNavStore.getState()

beforeEach(() => {
  useNavStore.setState({ route: { name: 'list' }, modes: {} })
})

describe('I25: modes per terminal', () => {
  it('a terminal never set is in chat mode', () => {
    expect(nav().modeFor('t1')).toBe('chat')
  })

  it('terminal on t1, back to the list, reopen t1 → terminal; t2 → chat', () => {
    nav().open('t1')
    nav().setMode('t1', 'terminal')
    nav().back()
    expect(nav().route).toEqual({ name: 'list' })
    nav().open('t1')
    expect(nav().route).toEqual({ name: 'terminal', terminalId: 't1' })
    expect(nav().modeFor('t1')).toBe('terminal')
    nav().open('t2')
    expect(nav().modeFor('t2')).toBe('chat')
    expect(nav().modeFor('t1')).toBe('terminal')
  })

  it('a notification route to t1 shows its kept mode', () => {
    nav().setMode('t1', 'chat')
    nav().past()
    const id = parseTerminalLink('claudewatcher://terminal/t1')
    expect(id).toBe('t1')
    nav().open(id ?? '')
    expect(nav().route).toEqual({ name: 'terminal', terminalId: 't1' })
    expect(nav().modeFor('t1')).toBe('chat')
  })

  it('a double tap on the same segment changes nothing', () => {
    nav().open('t1')
    nav().setMode('t1', 'chat')
    const route = nav().route
    const modes = { ...nav().modes }
    nav().setMode('t1', 'chat')
    expect(nav().modeFor('t1')).toBe('chat')
    expect(nav().modes).toEqual(modes)
    expect(nav().route).toEqual(route)
    nav().setMode('t1', 'terminal')
    nav().setMode('t1', 'terminal')
    expect(nav().modeFor('t1')).toBe('terminal')
  })
})
