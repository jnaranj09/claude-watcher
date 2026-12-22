// What feeds the operator-input recorder (spec 2026-12-21 scripted sessions): a key on the input
// path is noted and routed, a send's write is neither, and the terminal's end drops the entry.
import { describe, it, expect, vi } from 'vitest'
import { createOperatorInput } from '../pty/operatorInput'
import { createTerminalManager } from '../pty/terminalManager'
import type { IPtyLike } from '../pty/ptyFactory'
import { terminalInputHooks, type TerminalInputHub } from './terminalEvents'

const pty: IPtyLike = {
  pid: 7,
  onData: () => ({ dispose: () => undefined }),
  onExit: () => ({ dispose: () => undefined }),
  write: () => undefined,
  resize: () => undefined,
  pause: () => undefined,
  resume: () => undefined,
  kill: () => undefined
}

describe('terminalInputHooks', () => {
  it('notes and routes typed keys only, and forgets the terminal when it ends', () => {
    const operatorInput = createOperatorInput(() => 1000)
    const keyLaunched = vi.fn()
    const hub: TerminalInputHub = {
      sessionIdForTerminal: () => 's1',
      keyLaunched,
      interruptLaunched: vi.fn()
    }
    const manager = createTerminalManager({
      ptyFactory: () => pty,
      spawnDefaults: { file: '/bin/bash' },
      onExit: vi.fn(),
      log: () => undefined,
      ...terminalInputHooks(operatorInput, () => hub)
    })
    manager.spawn('t1', {}, 80, 24)
    manager.writeSend('t1', '\r')
    expect(operatorInput.lastWriteAt('t1')).toBeNull()
    expect(keyLaunched).not.toHaveBeenCalled()
    manager.input('t1', '1', 'phone')
    expect(operatorInput.lastWriteAt('t1')).toBe(1000)
    expect(keyLaunched).toHaveBeenCalledWith('s1', '1', 'phone')
    manager.stop('t1')
    expect(operatorInput.lastWriteAt('t1')).toBeNull()
  })
})
