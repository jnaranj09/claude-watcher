// `CH.terminalOpen` cases (a)-(d), spec 2026-11-25 §2 (main-unit / node project; no Electron). The
// REAL launch service and shell companion registry decide; the manager and the hub's spawn are
// fakes that record what they were asked.
import { describe, it, expect, vi } from 'vitest'
import { createLaunchService, type MintedLaunchSpawn } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { companionTerminalId, createShellCompanionRegistry } from '../pty/shellCompanion'
import {
  openTerminalCase,
  SHELL_SPAWN_SIZE,
  stopCompanionOfEndedParent,
  stopTerminalCase
} from './terminalOpenCases'

const CWD = '/home/op/proj'

function rig(over: { spawnOk?: boolean; spawnMinted?: boolean } = {}): {
  open: (terminalId: string) => ReturnType<typeof openTerminalCase>
  live: Set<string>
  launch: ReturnType<typeof createLaunchService>
  registry: ReturnType<typeof createShellCompanionRegistry>
  spawns: Array<{ terminalId: string; spec: unknown; cols: number; rows: number }>
  hubSpawns: MintedLaunchSpawn[]
} {
  let sessions = 0
  const launch = createLaunchService({
    launchedSet: createLaunchedSet(),
    isDirectory: () => true,
    spawn: (sessionId) => ({ file: '/bin/bash', args: ['-l', '-c', `claude '${sessionId}'`] }),
    newTerminalId: () => 'launch-1',
    newSessionId: () => `session-${++sessions}`
  })
  const live = new Set<string>()
  const spawns: Array<{ terminalId: string; spec: unknown; cols: number; rows: number }> = []
  const hubSpawns: MintedLaunchSpawn[] = []
  const manager = {
    has: (id: string) => live.has(id),
    spawn: (terminalId: string, spec: unknown, cols: number, rows: number) => {
      spawns.push({ terminalId, spec, cols, rows })
      if (over.spawnOk === false) return false
      live.add(terminalId)
      return true
    }
  }
  const registry = createShellCompanionRegistry({
    launch,
    isDirectory: () => true,
    manager: { has: (id) => live.has(id), stop: (id) => void live.delete(id) },
    log: vi.fn()
  })
  const spawnMinted =
    over.spawnMinted === false
      ? () => false
      : (terminalId: string, minted: MintedLaunchSpawn): boolean => {
          hubSpawns.push(minted)
          live.add(terminalId)
          return true
        }
  return {
    open: (terminalId) =>
      openTerminalCase(terminalId, { manager, launch, companions: registry, spawnMinted }),
    live,
    launch,
    registry,
    spawns,
    hubSpawns
  }
}

describe('terminal:open (a) a live terminal', () => {
  it('attaches and spawns nothing, mints nothing', () => {
    const r = rig()
    const { terminalId } = r.launch.launch({ cwd: CWD, name: 'n' })
    r.live.add(terminalId)
    expect(r.open(terminalId)).toBe('attach')
    expect(r.hubSpawns).toEqual([])
    expect(r.spawns).toEqual([])
    expect(r.launch.sessionIdFor(terminalId)).toBeNull() // no binding invented
  })

  it('a live plain shell attaches too', () => {
    const r = rig()
    r.live.add('host-term-0')
    expect(r.open('host-term-0')).toBe('attach')
    expect(r.spawns).toEqual([])
  })
})

describe('terminal:open (b) a dead session terminal with its launch recipe', () => {
  it('respawns through the hub with a FRESH id, binds it, then attaches', () => {
    const r = rig()
    const { terminalId } = r.launch.launch({ cwd: CWD, name: 'n' })
    r.launch.mintSpawn(terminalId) // the first spawn: session-1
    expect(r.launch.sessionIdFor(terminalId)).toBe('session-1')
    // The pty died (not live): the pane opens again.
    expect(r.open(terminalId)).toBe('attach')
    expect(r.hubSpawns).toHaveLength(1)
    expect(r.hubSpawns[0]?.sessionId).toBe('session-2') // a consumed --session-id is never re-used
    expect(r.launch.sessionIdFor(terminalId)).toBe('session-2')
    expect(r.spawns).toEqual([]) // the hub spawned it, not the plain-shell path
  })

  it('a launch spawned nothing (no terminal manager yet): the first open gets the initial prompt, a later respawn gets none', () => {
    const r = rig()
    const { terminalId } = r.launch.launch({ cwd: CWD, name: 'n', initialPrompt: 'do HT-1' })
    // No mint at launch: the window's first open is the first spawn (case b).
    expect(r.open(terminalId)).toBe('attach')
    expect(r.hubSpawns[0]?.initialPrompt).toBe('do HT-1')
    r.live.delete(terminalId) // claude exited; the pane opens again
    expect(r.open(terminalId)).toBe('attach')
    expect(r.hubSpawns[1]?.initialPrompt).toBeNull()
  })

  it('a respawn the hub could not spawn is spawn_failed', () => {
    const r = rig({ spawnMinted: false })
    const { terminalId } = r.launch.launch({ cwd: CWD, name: 'n' })
    expect(r.open(terminalId)).toBe('spawn_failed')
  })
})

describe('terminal:open (c) a shell companion or a #terminals plain-shell host', () => {
  it('a registered companion spawns $SHELL in its parent folder at the shell size', () => {
    const r = rig()
    const { terminalId: parent } = r.launch.launch({ cwd: CWD, name: 'n' })
    const companion = companionTerminalId(parent)
    expect(r.registry.register(parent)).toEqual({ ok: true, terminalId: companion })
    expect(r.open(companion)).toBe('attach')
    expect(r.spawns).toEqual([{ terminalId: companion, spec: { cwd: CWD }, ...SHELL_SPAWN_SIZE }])
    expect(r.hubSpawns).toEqual([]) // never a minted session
  })

  it('a host terminal spawns the default shell', () => {
    const r = rig()
    expect(r.open('host-term-0')).toBe('attach')
    expect(r.spawns).toEqual([{ terminalId: 'host-term-0', spec: {}, ...SHELL_SPAWN_SIZE }])
  })

  it('a failed shell spawn is spawn_failed', () => {
    const r = rig({ spawnOk: false })
    expect(r.open('host-term-0')).toBe('spawn_failed')
  })
})

describe('terminal:open (d) an unknown id', () => {
  it('is refused: no spawn, no mint', () => {
    const r = rig()
    expect(r.open('nonsense-id')).toBe('refused')
    expect(r.spawns).toEqual([])
    expect(r.hubSpawns).toEqual([])
  })

  it('a dead session terminal with no hub to spawn it is refused', () => {
    const r = rig()
    const { terminalId } = r.launch.launch({ cwd: CWD, name: 'n' })
    const out = openTerminalCase(terminalId, {
      manager: { has: () => false, spawn: () => true },
      launch: r.launch,
      companions: r.registry,
      spawnMinted: null
    })
    expect(out).toBe('refused')
  })
})

describe('terminal:stop', () => {
  function stopRig(isSession: boolean): {
    stop: (openToken?: string) => void
    calls: string[]
  } {
    const calls: string[] = []
    const manager = {
      detach: (id: string, sink: string) => calls.push(`detach ${id} ${sink}`),
      stop: (id: string, token?: string) => calls.push(`stop ${id} ${token ?? '-'}`)
    }
    return {
      calls,
      stop: (openToken) => stopTerminalCase('t1', openToken, { manager, isSession })
    }
  }

  it('a session terminal only detaches that mount: it is never killed', () => {
    const r = stopRig(true)
    r.stop('tokA')
    expect(r.calls).toEqual(['detach t1 tokA'])
  })

  it('a tokenless stop of a session terminal does nothing (no reader is named, no kill)', () => {
    const r = stopRig(true)
    r.stop()
    expect(r.calls).toEqual([])
  })

  it('a plain shell detaches the mount, then stops with the token (a stale one is the manager no-op)', () => {
    const r = stopRig(false)
    r.stop('tokA')
    expect(r.calls).toEqual(['detach t1 tokA', 'stop t1 tokA'])
  })

  it('a tokenless stop of a plain shell kills it', () => {
    const r = stopRig(false)
    r.stop()
    expect(r.calls).toEqual(['stop t1 -'])
  })
})

describe('terminal:open of a terminal main just spawned (first open)', () => {
  function firstOpenRig(): {
    r: ReturnType<typeof rig>
    terminalId: string
    open: () => ReturnType<typeof openTerminalCase>
  } {
    const r = rig()
    const { terminalId } = r.launch.launch({ cwd: CWD, name: 'n' })
    r.launch.mintSpawn(terminalId)
    const marked = new Set([terminalId])
    return {
      r,
      terminalId,
      open: () =>
        openTerminalCase(terminalId, {
          manager: { has: (id) => r.live.has(id), spawn: () => true },
          launch: r.launch,
          companions: r.registry,
          spawnMinted: (id, minted) => {
            r.hubSpawns.push(minted)
            r.live.add(id)
            return true
          },
          firstOpen: (id) => marked.delete(id)
        })
    }
  }

  it('dies before its first mount: a dead pane, NO respawn (the initial prompt must not run twice)', () => {
    const f = firstOpenRig()
    expect(f.open()).toBe('refused')
    expect(f.r.hubSpawns).toEqual([])
  })

  it('its spawn failed: the same dead pane, no respawn', () => {
    const f = firstOpenRig() // never live = the spawn failed or the pty died
    expect(f.open()).toBe('refused')
    expect(f.r.hubSpawns).toEqual([])
  })

  it('live at its first open: attaches; a LATER open of the dead terminal respawns (it had a reader)', () => {
    const f = firstOpenRig()
    f.r.live.add(f.terminalId)
    expect(f.open()).toBe('attach')
    f.r.live.delete(f.terminalId) // claude exited after the reader attached
    expect(f.open()).toBe('attach')
    expect(f.r.hubSpawns).toHaveLength(1)
  })
})

describe('a session terminal ends: its shell companion goes with it', () => {
  it('stops the companion once the parent is gone from the manager', () => {
    const r = rig()
    const { terminalId: parent } = r.launch.launch({ cwd: CWD, name: 'n' })
    const companion = companionTerminalId(parent)
    r.registry.register(parent)
    r.live.add(companion)
    stopCompanionOfEndedParent(parent, { has: (id) => r.live.has(id) }, r.registry)
    expect(r.registry.cwdFor(companion)).toBeNull()
    expect(r.live.has(companion)).toBe(false)
  })

  it('a parent still live (stale stop) keeps its companion; no registry is a no-op', () => {
    const r = rig()
    const { terminalId: parent } = r.launch.launch({ cwd: CWD, name: 'n' })
    r.registry.register(parent)
    r.live.add(parent)
    stopCompanionOfEndedParent(parent, { has: (id) => r.live.has(id) }, r.registry)
    expect(r.registry.cwdFor(companionTerminalId(parent))).toBe(CWD)
    expect(() => stopCompanionOfEndedParent(parent, { has: () => false }, null)).not.toThrow()
  })
})
