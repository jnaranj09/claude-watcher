// What the terminal manager's input and exit events do on the board (main-unit / node project; no
// Electron): the key seam of `onInput`, and the exit sequence of `onExit`.
import { describe, it, expect, vi } from 'vitest'
import { routeTerminalInput, handleTerminalExit, sizeOwnerReplay } from './terminalEvents'

function hubFake(sessionId: string | null = 's1'): {
  hub: Parameters<typeof routeTerminalInput>[0]
  calls: string[]
} {
  const calls: string[] = []
  return {
    calls,
    hub: {
      sessionIdForTerminal: () => sessionId,
      keyLaunched: (id, data, source) => calls.push(`key ${id} ${data} ${source}`),
      interruptLaunched: (id, data) => calls.push(`interrupt ${id} ${JSON.stringify(data)}`)
    }
  }
}

describe('routeTerminalInput', () => {
  it('ignores a paste or typed text (more than one char)', () => {
    const { hub, calls } = hubFake()
    routeTerminalInput(hub, 't1', 'hello', 'desktop')
    expect(calls).toEqual([])
  })

  it('ignores a key with no hub, or a terminal with no session', () => {
    const { calls } = hubFake()
    routeTerminalInput(null, 't1', '\x1b', 'desktop')
    routeTerminalInput(hubFake(null).hub, 't1', '\x1b', 'desktop')
    expect(calls).toEqual([])
  })

  it('sends an interrupt key to interruptLaunched, and logs the seen key', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { hub, calls } = hubFake()
    routeTerminalInput(hub, 't1', '\x1b', 'desktop')
    expect(calls).toEqual(['interrupt s1 "\\u001b"'])
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('code=interrupt_key_seen session=s1 key=')
    )
    log.mockRestore()
  })

  it('sends any other single key to keyLaunched with its source', () => {
    const { hub, calls } = hubFake()
    routeTerminalInput(hub, 't1', '1', 'phone')
    expect(calls).toEqual(['key s1 1 phone'])
  })
})

describe('handleTerminalExit', () => {
  it('clears the orphan, pushes the dead pane, removes the card, ends the terminal, stops the companion, in that order', () => {
    const order: string[] = []
    handleTerminalExit('t1', 3, 15, {
      clearOrphan: (id) => order.push(`orphan ${id}`),
      pushDeadPane: (id, code, signal) => order.push(`dead ${id} ${code} ${String(signal)}`),
      removeBoundCard: (id) => order.push(`remove ${id}`),
      terminalEnded: (id) => order.push(`ended ${id}`),
      stopCompanion: (id) => order.push(`companion ${id}`)
    })
    expect(order).toEqual(['orphan t1', 'dead t1 3 15', 'remove t1', 'ended t1', 'companion t1'])
  })
})

// A window that mounts while the phone owns the size (a reload) missed the push: main says it again.
describe('sizeOwnerReplay', () => {
  const phone = { terminalId: 't1', owner: 'phone', cols: 40, rows: 20 } as const
  it('replays the event when the phone owns the size', () => {
    expect(sizeOwnerReplay(phone)).toEqual(phone)
  })
  it('replays nothing when the desktop owns it, or the terminal has no owner event', () => {
    expect(sizeOwnerReplay({ terminalId: 't1', owner: 'desktop', cols: 80, rows: 24 })).toBeNull()
    expect(sizeOwnerReplay(null)).toBeNull()
  })
})
