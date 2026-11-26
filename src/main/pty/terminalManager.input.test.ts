// Spec 2026-11-25 §3 "Input": every sink may type, and all input goes through the one input path,
// so the observer (approvalKey / interruptKey) sees the phone's keys too, labelled `phone`.
import { describe, it, expect, vi } from 'vitest'
import { createTerminalManager } from './terminalManager'
import type { IPtyLike } from './ptyFactory'

function setup(): {
  mgr: ReturnType<typeof createTerminalManager>
  written: string[]
  seen: Array<[string, string, string]>
} {
  const written: string[] = []
  const seen: Array<[string, string, string]> = []
  const pty: IPtyLike = {
    pid: 7,
    onData: () => ({ dispose: () => undefined }),
    onExit: () => ({ dispose: () => undefined }),
    write: (d) => void written.push(d),
    resize: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    kill: () => undefined
  }
  const mgr = createTerminalManager({
    ptyFactory: () => pty,
    spawnDefaults: { file: '/bin/bash' },
    onExit: vi.fn(),
    onInput: (id, data, source) => void seen.push([id, data, source]),
    log: () => undefined
  })
  return { mgr, written, seen }
}

describe('terminalManager.input', () => {
  it('writes the phone keys to the pty and tells the observer the source is phone', () => {
    const { mgr, written, seen } = setup()
    mgr.spawn('t1', {}, 80, 24)
    expect(mgr.input('t1', '1', 'phone')).toBe(true)
    expect(written).toEqual(['1'])
    expect(seen).toEqual([['t1', '1', 'phone']])
  })

  it('an unknown terminal writes nothing and answers false', () => {
    const { mgr, written, seen } = setup()
    expect(mgr.input('nope', 'x', 'phone')).toBe(false)
    expect(written).toEqual([])
    expect(seen).toEqual([])
  })
})
