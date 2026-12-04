// `hub.watchSnapshot` (spec 2026-11-25 §1 "Renderer reload or crash recovery"): the board and the
// live terminals `launchAndSpawn` spawned, as the reloaded window needs them. The REAL engine and
// launch service with a fake terminal manager.
import { describe, it, expect, afterEach, vi } from 'vitest'
import type { Channel } from '../../shared/ipc/contract'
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

function rig(over: { liveTerminals?: Set<string> } = {}): {
  hub: SessionHub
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
  const terminalManager = {
    spawn: () => {
      return true
    },
    has: (id: string) => over.liveTerminals?.has(id) ?? true,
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
    getShellCompanions: () => null,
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
  return { hub, sent, attach: () => hub.attachWindow(port) }
}

describe('hub.watchSnapshot', () => {
  it('lists the launched card and its live terminal with label, workspace and session binding', () => {
    const { hub } = rig()
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work', workspaceId: 'ws-tpl' })
    const snap = hub.watchSnapshot()
    const sessionId = hub.list()[0]?.id
    expect(snap?.sessions.map((s) => s.id)).toEqual([sessionId])
    expect(snap?.terminals).toEqual([
      { terminalId: 'launch-1', sessionId, label: 'work', workspaceId: 'ws-tpl' }
    ])
  })

  it('leaves out a terminal whose pty is gone', () => {
    const live = new Set(['launch-2'])
    const { hub } = rig({ liveTerminals: live })
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'dead' })
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'alive' })
    expect(hub.watchSnapshot()?.terminals.map((t) => t.terminalId)).toEqual(['launch-2'])
  })

  it('is empty after the quit path cleared the terminals', () => {
    const { hub } = rig()
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    hub.clearTerminals()
    expect(hub.watchSnapshot()?.terminals).toEqual([])
  })

  it('forgets a terminal whose pty ended', () => {
    const { hub } = rig()
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    hub.terminalEnded('launch-1')
    expect(hub.watchSnapshot()?.terminals).toEqual([])
  })

  it('forgets a terminal that was stopped (no exit event) at the next snapshot, for good', () => {
    const live = new Set<string>()
    const { hub } = rig({ liveTerminals: live })
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'stopped' })
    expect(hub.watchSnapshot()?.terminals).toEqual([])
    live.add('launch-1') // an id is never reused: nothing of the old entry may come back
    expect(hub.watchSnapshot()?.terminals).toEqual([])
  })
})
