// A Past session Open on the REAL hub and launch service (the seams production binds in
// `registerLaunchIpc.ts`: `isLive = hub.hasSession`, `launch = hub.launchAndSpawn`), with a fake
// terminal manager. Proves what the API and phone doors rely on and their fake contexts cannot
// see: a second Open of the same record is `already_open` and spawns nothing (the card is on the
// board as soon as the first Open returns), and an Open never takes the desktop's view: the window
// is told only the binding and the hidden terminal, never raised, and the active workspace stays.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { CH, type Channel } from '../../shared/ipc/contract'
import type { PastSession } from '../../shared/schemas/pastSession'
import { createHookChannel } from '../hooks/hookChannel'
import { createLaunchService } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { openPastSession, type PastSessionOpenDeps } from '../pty/pastSessionOpen'
import { createSessionHub, type SessionHub, type SessionHubDeps } from '../hub/sessionHub'
import type { WindowPort } from '../hub/windowView'

const RECORD: PastSession = {
  id: 'bbbbbbbb-0000-4000-8000-000000000001',
  name: 'ticket work',
  cwd: '/home/op/proj',
  workspaceId: 'ws-other',
  tagIds: [],
  launchedAt: 1,
  endedAt: 2
}

let live: SessionHub | null = null
afterEach(() => {
  live?.dispose()
  live = null
})

function rig(): {
  hub: SessionHub
  spawned: string[]
  sent: Array<[Channel, unknown]>
  raise: ReturnType<typeof vi.fn>
  activeId: () => string
  deps: PastSessionOpenDeps
} {
  const launchedSet = createLaunchedSet()
  let n = 0
  const launchService = createLaunchService({
    launchedSet,
    isDirectory: () => true,
    spawn: (sessionId) => ({ file: '/bin/bash', args: ['-c', `claude ${sessionId}`] }),
    newTerminalId: () => `launch-${++n}`,
    newSessionId: () => `aaaaaaaa-0000-4000-8000-00000000000${n}`
  })
  const spawned: string[] = []
  const terminalManager = {
    spawn: (terminalId: string) => {
      spawned.push(terminalId)
      return true
    },
    pidOf: () => 4242
  }
  const follows = { rebind: vi.fn() }
  let active = 'ws-active'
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
    requireWorkspacesStore: () => ({
      activeId: () => active,
      setActive: (id: string) => void (active = id)
    }),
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
  const raise = vi.fn()
  const port: WindowPort = {
    send: (channel, payload) => sent.push([channel, payload]),
    raise,
    isDestroyed: () => false,
    isFocused: () => false
  }
  hub.attachWindow(port)
  sent.length = 0
  const openDeps: PastSessionOpenDeps = {
    get: (id) => (id === RECORD.id ? RECORD : null),
    isDirectory: () => true,
    isLive: (id) => hub.hasSession(id),
    hasTranscript: () => true,
    runningElsewhere: () => false,
    tagExists: () => true,
    launch: (req) => hub.launchAndSpawn(req)
  }
  return { hub, spawned, sent, raise, activeId: () => active, deps: openDeps }
}

describe('a Past session Open on the real hub', () => {
  it('a second Open of the same record is already_open and spawns once', () => {
    const r = rig()
    const first = openPastSession({ id: RECORD.id }, r.deps)
    expect(first).toMatchObject({ ok: true, workspaceId: 'ws-other' })
    expect(r.hub.hasSession(RECORD.id)).toBe(true)
    const second = openPastSession({ id: RECORD.id }, r.deps)
    expect(second).toEqual({ ok: false, code: 'already_open' })
    expect(r.spawned).toHaveLength(1)
  })

  it('never takes the view: the window is told the binding and the hidden terminal only', () => {
    const r = rig()
    expect(openPastSession({ id: RECORD.id }, r.deps)).toEqual({
      ok: true,
      terminalId: 'launch-1',
      workspaceId: 'ws-other',
      name: RECORD.name
    })
    expect(r.raise).not.toHaveBeenCalled()
    expect(r.activeId()).toBe('ws-active')
    const channels = new Set(r.sent.map(([ch]) => ch))
    expect(channels.has(CH.launchRequested)).toBe(true)
    expect(channels.has(CH.attentionActivate)).toBe(false)
    expect(r.sent.find(([ch]) => ch === CH.launchRequested)?.[1]).toEqual({
      terminalId: 'launch-1',
      label: RECORD.name,
      workspaceId: 'ws-other'
    })
  })
})
