// The guarded send's screen read (spec 2026-12-21 scripted sessions): the terminal's mirror is
// flushed first, so the cells read hold every chunk the pty printed before the call; an unknown or
// ended terminal reads null.
import { describe, it, expect, vi } from 'vitest'
import { createTerminalManager } from './terminalManager'
import type { IPtyLike } from './ptyFactory'
import type { ScreenRead } from '../send/screenRead'

function printingTerminal(): {
  mgr: ReturnType<typeof createTerminalManager>
  print: (data: string) => void
} {
  let emit: (data: string) => void = () => undefined
  const pty: IPtyLike = {
    pid: 9,
    onData: (cb) => {
      emit = cb
      return { dispose: () => undefined }
    },
    onExit: () => ({ dispose: () => undefined }),
    write: () => undefined,
    resize: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    kill: () => undefined
  }
  const mgr = createTerminalManager({
    ptyFactory: () => pty,
    spawnDefaults: { file: '/bin/sh' },
    onExit: vi.fn(),
    log: () => undefined
  })
  return { mgr, print: (data) => emit(data) }
}

const read = (
  mgr: ReturnType<typeof createTerminalManager>,
  terminalId: string
): Promise<ScreenRead | null> => new Promise((resolve) => mgr.readScreen(terminalId, resolve))

const rowText = (screen: ScreenRead | null, row: number): string =>
  (screen?.rows[row] ?? [])
    .map((c) => c.ch)
    .join('')
    .trimEnd()

describe('terminalManager.readScreen', () => {
  it('reads the cells after every chunk printed before the call is parsed', async () => {
    const { mgr, print } = printingTerminal()
    mgr.spawn('t1', {}, 40, 5)
    print('first line\r\n')
    print('\x1b[2m> \x1b[0mtyped')
    const screen = await read(mgr, 't1')
    expect(rowText(screen, 0)).toBe('first line')
    expect(rowText(screen, 1)).toBe('> typed')
    expect(screen?.rows[1]?.[0]?.dim).toBe(true)
    expect({ row: screen?.cursorRow, col: screen?.cursorCol }).toEqual({ row: 1, col: 7 })
  })

  it('reads null for an unknown terminal and for one that ended', async () => {
    const { mgr } = printingTerminal()
    expect(await read(mgr, 'nope')).toBeNull()
    mgr.spawn('t1', {}, 40, 5)
    mgr.stop('t1')
    expect(await read(mgr, 't1')).toBeNull()
  })
})
