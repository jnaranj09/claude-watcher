// The guarded send's own pty writer (spec 2026-12-21 scripted sessions): it types into the pty
// without the `onInput` observer, so a send's Enter is never read as an operator key.
import { describe, it, expect, vi } from 'vitest'
import { createTerminalManager, type TerminalManagerOptions } from './terminalManager'
import type { IPtyLike } from './ptyFactory'
import { routeTerminalInput, type TerminalInputHub } from '../ipc/terminalEvents'

function setup(options: Partial<TerminalManagerOptions> = {}): {
  mgr: ReturnType<typeof createTerminalManager>
  written: string[]
  exit: () => void
  breakWrite: () => void
  logs: string[]
} {
  const written: string[] = []
  const logs: string[] = []
  let broken = false
  let onExit: (e: { exitCode: number }) => void = () => undefined
  const pty: IPtyLike = {
    pid: 7,
    onData: () => ({ dispose: () => undefined }),
    onExit: (cb) => {
      onExit = cb
      return { dispose: () => undefined }
    },
    write: (d) => {
      if (broken) throw new Error('gone')
      written.push(d)
    },
    resize: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    kill: () => undefined
  }
  const mgr = createTerminalManager({
    ptyFactory: () => pty,
    spawnDefaults: { file: '/bin/bash' },
    onExit: vi.fn(),
    log: (m) => void logs.push(m),
    ...options
  })
  return {
    mgr,
    written,
    exit: () => onExit({ exitCode: 0 }),
    breakWrite: () => void (broken = true),
    logs
  }
}

describe('terminalManager.writeSend', () => {
  it('writes to the pty and never calls onInput', () => {
    const onInput = vi.fn()
    const { mgr, written } = setup({ onInput })
    mgr.spawn('t1', {}, 80, 24)
    expect(mgr.writeSend('t1', 'hello')).toBe(true)
    expect(written).toEqual(['hello'])
    expect(onInput).not.toHaveBeenCalled()
  })

  it('answers false and writes nothing for an unknown or ended terminal', () => {
    const { mgr, written } = setup()
    expect(mgr.writeSend('nope', 'x')).toBe(false)
    mgr.spawn('t1', {}, 80, 24)
    mgr.stop('t1')
    expect(mgr.writeSend('t1', 'x')).toBe(false)
    expect(written).toEqual([])
  })

  it('answers false when the pty write throws, logging a code only', () => {
    const { mgr, breakWrite, logs } = setup()
    mgr.spawn('t1', {}, 80, 24)
    breakWrite()
    expect(mgr.writeSend('t1', 'secret')).toBe(false)
    expect(logs).toEqual(['[claude-watcher][term] code=pty_write_failed'])
  })

  it('its Enter does not answer a permission prompt; a typed Enter does', () => {
    const keyLaunched = vi.fn()
    // The hub of a NeedsPermission card: `keyLaunched` is what would answer it.
    const hub: TerminalInputHub = {
      sessionIdForTerminal: () => 's1',
      keyLaunched,
      interruptLaunched: vi.fn()
    }
    const { mgr } = setup({
      onInput: (id, data, source) => routeTerminalInput(hub, id, data, source)
    })
    mgr.spawn('t1', {}, 80, 24)
    mgr.writeSend('t1', '\r')
    expect(keyLaunched).not.toHaveBeenCalled()
    mgr.input('t1', '\r', 'desktop')
    expect(keyLaunched).toHaveBeenCalledWith('s1', '\r', 'desktop')
  })
})

describe('terminalManager onEnded', () => {
  it.each([
    ['the pty exiting', (s: ReturnType<typeof setup>) => s.exit()],
    ['an explicit stop', (s: ReturnType<typeof setup>) => s.mgr.stop('t1')],
    ['destroyAll', (s: ReturnType<typeof setup>) => s.mgr.destroyAll()]
  ])('fires once after %s', (_name, end) => {
    const onEnded = vi.fn()
    const s = setup({ onEnded })
    s.mgr.spawn('t1', {}, 80, 24)
    end(s)
    s.mgr.stop('t1')
    expect(onEnded.mock.calls).toEqual([['t1']])
  })

  it('a throwing observer never breaks the stop', () => {
    const s = setup({
      onEnded: () => {
        throw new Error('boom')
      }
    })
    s.mgr.spawn('t1', {}, 80, 24)
    expect(() => s.mgr.stop('t1')).not.toThrow()
    expect(s.mgr.has('t1')).toBe(false)
  })
})
