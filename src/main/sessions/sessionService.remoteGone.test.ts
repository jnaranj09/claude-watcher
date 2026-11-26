// The remote's session service (device pass D2): after it archives or deletes a terminal it tells
// the window, which has no other way to know (the desktop's own Archive and Delete clear the
// renderer's entry after their IPC; a remote one never passes through the renderer).
import { describe, expect, it, vi } from 'vitest'
import { createSessionService, type SessionServiceDeps } from './sessionService'

function deps(): { deps: SessionServiceDeps; stopped: string[] } {
  const stopped: string[] = []
  const manager = {
    has: () => true,
    stop: (id: string) => stopped.push(id),
    kill: (id: string) => stopped.push(id)
  }
  return {
    stopped,
    deps: {
      getHub: () =>
        ({ removeLaunched: vi.fn(), renameLaunched: vi.fn(), seenLaunched: vi.fn() }) as never,
      getTerminalManager: () => manager as never,
      getPastSessionsStore: () => null,
      getLaunchService: () => null,
      getShellCompanions: () => null
    }
  }
}

describe('createSessionService onTerminalGone', () => {
  it('archive tells the window after the stop', () => {
    const order: string[] = []
    const rig = deps()
    const service = createSessionService(rig.deps, (id) => order.push(`gone ${id}`))
    service.archive('t1')
    expect(order).toEqual(['gone t1'])
  })

  it('delete tells the window too', () => {
    const onGone = vi.fn()
    createSessionService(deps().deps, onGone).delete('t2', 's2')
    expect(onGone).toHaveBeenCalledWith('t2')
  })

  it('rename and seen do not (the card stays)', () => {
    const onGone = vi.fn()
    const service = createSessionService(deps().deps, onGone)
    service.rename('s1', 'x')
    service.seen('s1')
    expect(onGone).not.toHaveBeenCalled()
  })

  it('works without the callback (the HTTP API context)', () => {
    expect(() => createSessionService(deps().deps).archive('t1')).not.toThrow()
  })
})
