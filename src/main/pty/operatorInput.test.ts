// When the operator last typed into each terminal (spec 2026-12-21 scripted sessions). Fed by the
// manager's `onInput` observer (desktop and phone), read by the guarded send.
import { describe, it, expect, vi } from 'vitest'
import { createOperatorInput } from './operatorInput'
import { createTerminalManager } from './terminalManager'
import type { IPtyLike } from './ptyFactory'

function setup(): { rec: ReturnType<typeof createOperatorInput>; at: (t: number) => void } {
  let now = 0
  const rec = createOperatorInput(() => now)
  return { rec, at: (t) => void (now = t) }
}

describe('createOperatorInput', () => {
  it('has nothing for a terminal nobody typed into', () => {
    const { rec } = setup()
    expect(rec.lastWriteAt('t1')).toBeNull()
    expect(rec.writesSince('t1', 0)).toBe(0)
  })

  it('keeps the time of the last write', () => {
    const { rec, at } = setup()
    at(1000)
    rec.note('t1')
    expect(rec.lastWriteAt('t1')).toBe(1000)
    at(1200)
    rec.note('t1')
    expect(rec.lastWriteAt('t1')).toBe(1200)
  })

  it('counts the writes since a time, per terminal', () => {
    const { rec, at } = setup()
    at(800)
    rec.note('t1')
    at(950)
    rec.note('t1')
    at(990)
    rec.note('t1')
    rec.note('t2')
    expect(rec.writesSince('t1', 900)).toBe(2)
  })

  it('counts a write in the same millisecond as the asked time (R11)', () => {
    const { rec, at } = setup()
    at(900)
    rec.note('t1')
    expect(rec.writesSince('t1', 900)).toBe(1)
    expect(rec.writesSince('t1', 901)).toBe(0)
  })

  it('drop forgets one terminal only', () => {
    const { rec, at } = setup()
    at(1000)
    rec.note('t1')
    rec.note('t2')
    rec.drop('t1')
    expect(rec.lastWriteAt('t1')).toBeNull()
    expect(rec.writesSince('t1', 0)).toBe(0)
    expect(rec.lastWriteAt('t2')).toBe(1000)
  })

  it('a phone key through the manager observer reaches note', () => {
    const { rec, at } = setup()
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
    const mgr = createTerminalManager({
      ptyFactory: () => pty,
      spawnDefaults: { file: '/bin/bash' },
      onExit: vi.fn(),
      onInput: (id) => rec.note(id),
      log: () => undefined
    })
    mgr.spawn('t1', {}, 80, 24)
    at(500)
    mgr.input('t1', 'x', 'phone')
    expect(rec.lastWriteAt('t1')).toBe(500)
  })
})
