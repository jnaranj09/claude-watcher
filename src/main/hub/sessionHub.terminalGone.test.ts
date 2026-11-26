// `hub.terminalGone` (device pass D2): a terminal stopped by a caller that is not the window (a phone
// Archive or Delete) is pushed to the window, so it drops the entry instead of freezing on it. The
// rig is the one of sessionHub.launch.test.ts.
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
  const terminalManager = {
    spawn: (terminalId: string, _spec: unknown, cols: number, rows: number) => {
      spawned.push({ terminalId, cols, rows })
      return over.spawnOk !== false
    },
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
  return { hub, spawned, sent, attach: () => hub.attachWindow(port) }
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
