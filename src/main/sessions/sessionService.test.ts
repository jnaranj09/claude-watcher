import { describe, expect, it, vi } from 'vitest'
import { createSessionService, type SessionServiceDeps } from './sessionService'

function deps(over: Partial<Record<keyof SessionServiceDeps, unknown>> = {}): SessionServiceDeps {
  return {
    getHub: () => null,
    getTerminalManager: () => null,
    getPastSessionsStore: () => null,
    getLaunchService: () => null,
    getShellCompanions: () => null,
    ...over
  } as unknown as SessionServiceDeps
}

describe('sessionService', () => {
  it('knows a live terminal and a dead one that still has its recipe, nothing else', () => {
    const svc = createSessionService(
      deps({
        getTerminalManager: () => ({ has: (id: string) => id === 'live' }),
        getLaunchService: () => ({ peekSpawnOverride: (id: string) => (id === 'dead' ? {} : null) })
      })
    )
    expect(svc.knowsTerminal('live')).toBe(true)
    expect(svc.knowsTerminal('dead')).toBe(true)
    expect(svc.knowsTerminal('nope')).toBe(false)
  })

  it('rename and seen go to the hub; with no hub they are quiet no-ops', () => {
    const renameLaunched = vi.fn()
    const seenLaunched = vi.fn()
    const svc = createSessionService(deps({ getHub: () => ({ renameLaunched, seenLaunched }) }))
    svc.rename('s1', 'new')
    svc.seen('s1')
    expect(renameLaunched).toHaveBeenCalledWith('s1', 'new')
    expect(seenLaunched).toHaveBeenCalledWith('s1')
    expect(() => createSessionService(deps()).rename('s1', 'x')).not.toThrow()
  })

  it('archive and delete without a terminal manager throw like the IPC handlers did', () => {
    const svc = createSessionService(deps())
    expect(() => svc.archive('t')).toThrow('terminal manager not initialized')
    expect(() => svc.delete('t', null)).toThrow('terminal manager not initialized')
  })
})
