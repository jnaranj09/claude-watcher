// Spec 2026-11-25 §4 — size ownership. The phone owns a pty's size while the remote viewer's
// terminal is that terminal (its cols×rows); the desktop owns it otherwise. `terminalManager`
// derives the owner from an injected `remoteView`, resizes the pty AND the mirror on an owner
// change, and reports it (`onSizeOwner`). `CH.terminalResize` (`resize`) always remembers the
// desktop's size and resizes the pty only while the desktop owns it.
import { describe, it, expect, vi } from 'vitest'
import { Terminal } from '@xterm/headless'
import { createTerminalManager, type PortLike } from './terminalManager'
import { setTestRemoteViewer, TEST_DEVICE_ID } from './testRemoteViewer'
import type { IPtyLike } from './ptyFactory'
import type { TerminalPortMainMessage } from '../../shared/ipc/contract'
import type { SizeOwnerEvent } from './terminalManager'

function makePty(): { pty: IPtyLike; emit: (d: string) => void; resizes: Array<[number, number]> } {
  let dataCb: ((d: string) => void) | null = null
  const resizes: Array<[number, number]> = []
  return {
    pty: {
      pid: 7,
      onData: (cb) => {
        dataCb = cb
        return { dispose: () => undefined }
      },
      onExit: () => ({ dispose: () => undefined }),
      write: () => undefined,
      resize: (c, r) => {
        resizes.push([c, r])
      },
      pause: () => undefined,
      resume: () => undefined,
      kill: () => undefined
    },
    emit: (d) => dataCb?.(d),
    resizes
  }
}

type View = { terminalId: string | null; cols: number; rows: number } | null

function setup(): {
  mgr: ReturnType<typeof createTerminalManager>
  ptys: Map<string, ReturnType<typeof makePty>>
  events: SizeOwnerEvent[]
  setView: (v: View) => void
} {
  const ptys = new Map<string, ReturnType<typeof makePty>>()
  const events: SizeOwnerEvent[] = []
  let view: View = null
  let seq = 0
  const mgr = createTerminalManager({
    ptyFactory: () => {
      const p = makePty()
      ptys.set(`t${++seq}`, p)
      return p.pty
    },
    spawnDefaults: { file: '/bin/bash' },
    onExit: vi.fn(),
    log: () => undefined,
    remoteView: () => view,
    onSizeOwner: (e) => events.push(e)
  })
  return { mgr, ptys, events, setView: (v) => (view = v) }
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 15))

describe('size ownership', () => {
  it('the desktop owns the size with no remote view: a resize reaches the pty, no owner event', () => {
    const { mgr, ptys, events } = setup()
    mgr.spawn('t1', {}, 120, 40)
    mgr.resize('t1', 200, 50)
    expect(ptys.get('t1')?.resizes).toEqual([[200, 50]])
    mgr.refreshSizeOwners()
    expect(events).toEqual([])
    expect(mgr.sizeOwnerOf('t1')).toEqual({
      terminalId: 't1',
      owner: 'desktop',
      cols: 200,
      rows: 50
    })
  })

  it('the phone viewing a terminal takes its size: pty resized, owner pushed with cols and rows', () => {
    const { mgr, ptys, events, setView } = setup()
    mgr.spawn('t1', {}, 200, 50)
    setView({ terminalId: 't1', cols: 40, rows: 20 })
    mgr.refreshSizeOwners()
    expect(ptys.get('t1')?.resizes).toEqual([[40, 20]])
    expect(events).toEqual([{ terminalId: 't1', owner: 'phone', cols: 40, rows: 20 }])
  })

  it('resizes the mirror too: a snapshot after the handoff wraps at the phone width', async () => {
    const { mgr, ptys, setView } = setup()
    mgr.spawn('t1', {}, 200, 50)
    setView({ terminalId: 't1', cols: 40, rows: 20 })
    mgr.refreshSizeOwners()
    ptys.get('t1')?.emit('a'.repeat(50))
    const posts: TerminalPortMainMessage[] = []
    const port: PortLike = {
      postMessage: (m) => posts.push(m),
      onMessage: () => undefined,
      start: () => undefined,
      close: () => undefined
    }
    mgr.attach('t1', { id: 'w', port })
    await settle()
    const snap = posts.find((m) => m.type === 'snapshot')
    const t = new Terminal({ cols: 40, rows: 20, allowProposedApi: true })
    await new Promise<void>((done) => t.write(snap?.type === 'snapshot' ? snap.data : '', done))
    expect(t.buffer.active.getLine(0)?.translateToString(true)).toBe('a'.repeat(40))
    expect(t.buffer.active.getLine(1)?.translateToString(true)).toBe('a'.repeat(10))
    t.dispose()
  })

  it('a desktop resize while the phone owns is remembered, not applied; it applies when the size returns', () => {
    const { mgr, ptys, events, setView } = setup()
    mgr.spawn('t1', {}, 120, 40)
    setView({ terminalId: 't1', cols: 40, rows: 20 })
    mgr.refreshSizeOwners()
    mgr.resize('t1', 200, 50)
    expect(ptys.get('t1')?.resizes).toEqual([[40, 20]])
    setView(null)
    mgr.refreshSizeOwners()
    expect(ptys.get('t1')?.resizes).toEqual([
      [40, 20],
      [200, 50]
    ])
    expect(events.at(-1)).toEqual({ terminalId: 't1', owner: 'desktop', cols: 200, rows: 50 })
  })

  it('the phone moving to another terminal hands the first one back and takes the second', () => {
    const { mgr, ptys, events, setView } = setup()
    mgr.spawn('t1', {}, 120, 40)
    mgr.spawn('t2', {}, 100, 30)
    setView({ terminalId: 't1', cols: 40, rows: 20 })
    mgr.refreshSizeOwners()
    setView({ terminalId: 't2', cols: 40, rows: 20 })
    mgr.refreshSizeOwners()
    expect(ptys.get('t1')?.resizes).toEqual([
      [40, 20],
      [120, 40]
    ])
    expect(ptys.get('t2')?.resizes).toEqual([[40, 20]])
    expect(events.slice(1)).toEqual(
      expect.arrayContaining([
        { terminalId: 't1', owner: 'desktop', cols: 120, rows: 40 },
        { terminalId: 't2', owner: 'phone', cols: 40, rows: 20 }
      ])
    )
  })

  it('a phone view with no terminal, or a socket gone, leaves the desktop owning', () => {
    const { mgr, events, setView } = setup()
    mgr.spawn('t1', {}, 120, 40)
    setView({ terminalId: null, cols: 40, rows: 20 })
    mgr.refreshSizeOwners()
    expect(events).toEqual([])
    expect(mgr.sizeOwnerOf('t1')?.owner).toBe('desktop')
  })

  it('the phone rotating (new size, same terminal) is pushed again; an unchanged view is not', () => {
    const { mgr, ptys, events, setView } = setup()
    mgr.spawn('t1', {}, 120, 40)
    setView({ terminalId: 't1', cols: 40, rows: 20 })
    mgr.refreshSizeOwners()
    mgr.refreshSizeOwners()
    expect(events).toHaveLength(1)
    setView({ terminalId: 't1', cols: 80, rows: 12 })
    mgr.refreshSizeOwners()
    expect(events.at(-1)).toEqual({ terminalId: 't1', owner: 'phone', cols: 80, rows: 12 })
    expect(ptys.get('t1')?.resizes.at(-1)).toEqual([80, 12])
  })

  it('a terminal spawned while the phone already views it starts at the phone size and says so', () => {
    const { mgr, ptys, events, setView } = setup()
    setView({ terminalId: 't1', cols: 40, rows: 20 })
    mgr.spawn('t1', {}, 120, 40)
    expect(ptys.get('t1')?.resizes).toEqual([[40, 20]])
    expect(events).toEqual([{ terminalId: 't1', owner: 'phone', cols: 40, rows: 20 }])
    mgr.resize('t1', 200, 50)
    setView(null)
    mgr.refreshSizeOwners()
    expect(ptys.get('t1')?.resizes.at(-1)).toEqual([200, 50])
  })

  it('an unknown terminal has no owner', () => {
    const { mgr } = setup()
    expect(mgr.sizeOwnerOf('nope')).toBeNull()
  })
})

describe('setTestRemoteViewer', () => {
  it('sets a fake remote viewer for a terminal, and clears it with a null terminal', () => {
    const hub = { setRemoteViewer: vi.fn() }
    setTestRemoteViewer(hub, 't1', 40, 20)
    expect(hub.setRemoteViewer).toHaveBeenLastCalledWith({
      kind: 'remote',
      deviceId: TEST_DEVICE_ID,
      terminalId: 't1',
      cols: 40,
      rows: 20
    })
    setTestRemoteViewer(hub, null, 40, 20)
    expect(hub.setRemoteViewer).toHaveBeenLastCalledWith(null)
  })
})
