// `hub.terminalGone` (device pass D2): a terminal stopped by a caller that is not the window (a phone
// Archive or Delete) is pushed to the window, so it drops the entry instead of freezing on it. The
// rig is the one of sessionHub.launch.test.ts. `hub.respawnDead` (a phone's `New session` on a dead
// pane) is covered here too: it shares the rig and the launched-terminal bookkeeping.
//
// (rig comment) `hub.launchAndSpawn` (spec 2026-11-25 §2): THE one way a session spawns. These run the REAL
// engine and the REAL launch service with a fake terminal manager: the pty spawns in main at the
// desktop's last size (120x40 before any resize), the card exists at once, and the window is told
// about the terminal after, with focus untouched. No window is needed for any of it.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { CH, type Channel } from '../../shared/ipc/contract'
import { createHookChannel } from '../hooks/hookChannel'
import { createLaunchService } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { createSessionHub, type SessionHub, type SessionHubDeps } from './sessionHub'
import type { WindowPort } from './windowView'

let live: SessionHub | null = null
afterEach(() => {
  live?.dispose()
  live = null
})

interface Spawned {
  terminalId: string
  cols: number
  rows: number
}

function rig(over: { spawnOk?: boolean; companions?: unknown } = {}): {
  hub: SessionHub
  spawned: Spawned[]
  sent: Array<[Channel, unknown]>
  attach: () => void
  /** The terminals whose pty is alive: delete one to make its pane dead. */
  ptys: Set<string>
} {
  const launchedSet = createLaunchedSet()
  let n = 0
  const launchService = createLaunchService({
    launchedSet,
    isDirectory: (p) => p !== '/missing',
    spawn: (sessionId) => ({ file: '/bin/bash', args: ['-c', `claude ${sessionId}`] }),
    newTerminalId: () => `launch-${++n}`,
    newSessionId: () => `aaaaaaaa-0000-4000-8000-00000000000${n}`
  })
  const spawned: Spawned[] = []
  const ptys = new Set<string>()
  const terminalManager = {
    spawn: (terminalId: string, _spec: unknown, cols: number, rows: number) => {
      spawned.push({ terminalId, cols, rows })
      if (over.spawnOk === false) return false
      ptys.add(terminalId)
      return true
    },
    has: (terminalId: string) => ptys.has(terminalId),
    pidOf: () => 4242
  }
  const follows = { rebind: vi.fn() }
  const deps = {
    hookPort: 0,
    now: () => 1_000,
    isSessionLive: () => false,
    hookChannel: createHookChannel(),
    hookSettingsFiles: follows,
    launchedSet,
    sessionSetup: { accept: () => true, rebind: vi.fn() },
    livePastSessions: { onSession: vi.fn(), notePath: vi.fn(), onRemoved: vi.fn() },
    orphanRegistry: { claim: () => null, clear: vi.fn() },
    processSessions: {},
    serverHealth: { hookBound: vi.fn(), hookFailed: vi.fn(), hookClosed: vi.fn() },
    getLaunchService: () => launchService,
    getTerminalManager: () => terminalManager,
    getShellCompanions: () => over.companions ?? null,
    getSettingsStore: () => null,
    getTagsStore: () => null,
    getPastSessionsStore: () => null,
    requireWorkspacesStore: () => ({ activeId: () => 'ws-active' }),
    rulesSnapshot: () => ({ rules: [], brokenIds: new Set<string>() }),
    apiLog: vi.fn(),
    getGoalsStore: () => null,
    goalMcp: { tokens: follows, proposals: follows, configs: follows, endpoint: {} },
    memoryMcp: { tokens: follows, configs: follows, recall: follows, endpoint: {}, modRoutes: [] },
    memoryActivity: follows,
    getMemoryStore: () => null,
    getMemoryCommands: () => null,
    extractor: {
      stop: vi.fn(),
      stopFailed: vi.fn(),
      ended: vi.fn(),
      forget: vi.fn(),
      rebind: vi.fn()
    }
  }
  const hub = createSessionHub(deps as unknown as SessionHubDeps)
  live = hub
  const sent: Array<[Channel, unknown]> = []
  const port: WindowPort = {
    send: (channel, payload) => sent.push([channel, payload]),
    raise: vi.fn(),
    isDestroyed: () => false,
    isFocused: () => false
  }
  return { hub, spawned, sent, ptys, attach: () => hub.attachWindow(port) }
}

describe('hub.terminalGone', () => {
  it('pushes the terminal id to the window, after validating it', () => {
    const { hub, sent, attach } = rig()
    attach()
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    hub.terminalGone(terminalId)
    expect(sent.filter(([ch]) => ch === CH.launchTerminalGone)).toEqual([
      [CH.launchTerminalGone, { terminalId }]
    ])
  })

  it('drops the terminal from what a reloaded window would register again', () => {
    const { hub, attach } = rig()
    attach()
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    hub.terminalGone(terminalId)
    expect(hub.watchSnapshot()?.terminals.map((t) => t.terminalId) ?? []).not.toContain(terminalId)
  })

  it('with no window nothing is pushed, and a blank id is never pushed', () => {
    const { hub, sent, attach } = rig()
    hub.terminalGone('launch-1')
    attach()
    hub.terminalGone('')
    expect(sent.filter(([ch]) => ch === CH.launchTerminalGone)).toEqual([])
  })
})

describe('hub.respawnDead', () => {
  it('respawns a dead launch terminal in place: a new pty and the card back', () => {
    const { hub, spawned, ptys, attach } = rig()
    attach()
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    ptys.delete(terminalId)
    expect(hub.respawnDead(terminalId)).toBe('ok')
    expect(spawned.map((s) => s.terminalId)).toEqual([terminalId, terminalId])
    const second = hub.sessionIdForTerminal(terminalId)
    expect(second).not.toBeNull()
    expect(hub.getSession(second ?? '')).toBeDefined()
  })

  it('a terminal whose pty is alive is not_dead and spawns nothing', () => {
    const { hub, spawned } = rig()
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    expect(hub.respawnDead(terminalId)).toBe('not_dead')
    expect(spawned).toHaveLength(1)
  })

  it('a terminal with no launch recipe is unknown_terminal', () => {
    const { hub, spawned } = rig()
    expect(hub.respawnDead('never-launched')).toBe('unknown_terminal')
    expect(spawned).toEqual([])
  })

  it('a pty that does not start is spawn_failed', () => {
    const { hub, ptys } = rig({ spawnOk: false })
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    expect(ptys.has(terminalId)).toBe(false)
    expect(hub.respawnDead(terminalId)).toBe('spawn_failed')
  })

  it('a first-open guard is cleared: the respawned terminal may respawn again later', () => {
    const { hub, ptys } = rig()
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    ptys.delete(terminalId)
    hub.respawnDead(terminalId)
    expect(hub.consumeFirstOpen(terminalId)).toBe(false)
  })
})
