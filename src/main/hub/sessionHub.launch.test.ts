// `hub.launchAndSpawn` (spec 2026-11-25 §2): THE one way a session spawns. These run the REAL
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

describe('hub.launchAndSpawn', () => {
  it('spawns in main with NO window, at 120x40 before any resize, and the card exists at once', () => {
    const { hub, spawned } = rig()
    const out = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
    expect(out).toEqual({ terminalId: 'launch-1', workspaceId: 'ws-active' })
    expect(spawned).toEqual([{ terminalId: 'launch-1', cols: 120, rows: 40 }])
    expect(hub.list()).toHaveLength(1)
    expect(hub.list()[0]).toMatchObject({ sessionName: 'work', workspaceId: 'ws-active' })
    expect(hub.sessionIdForTerminal('launch-1')).toBe(hub.list()[0]?.id)
  })

  it('spawns at the size the desktop last reported, for any terminal', () => {
    const { hub, spawned } = rig()
    hub.noteDesktopSize(100, 30)
    hub.noteDesktopSize(90, 25)
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'a' })
    expect(spawned[0]).toMatchObject({ cols: 90, rows: 25 })
  })

  it('tells the window the binding, then the terminal, hidden', () => {
    const { hub, sent, attach } = rig()
    attach()
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'work', workspaceId: 'ws-tpl' })
    const channels = sent.map(([ch]) => ch)
    expect(channels).toContain(CH.launchCorrelated)
    expect(sent.find(([ch]) => ch === CH.launchRequested)?.[1]).toEqual({
      terminalId: 'launch-1',
      label: 'work',
      workspaceId: 'ws-tpl'
    })
    expect(channels.indexOf(CH.launchCorrelated)).toBeLessThan(channels.indexOf(CH.launchRequested))
  })

  it('a folder that is gone throws folder_missing and spawns nothing', () => {
    const { hub, spawned } = rig()
    expect(() => hub.launchAndSpawn({ cwd: '/missing', name: 'x' })).toThrow('folder_missing')
    expect(spawned).toEqual([])
    expect(hub.list()).toEqual([])
  })

  it('a pty that fails to spawn leaves no card', () => {
    const { hub } = rig({ spawnOk: false })
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'x' })
    expect(hub.list()).toEqual([])
  })

  it('the launch seam works with no window while the board seam does not', () => {
    const { hub, spawned } = rig()
    expect(hub.apiSeam()).toBeNull()
    hub.launchSeam().requestLaunch({ cwd: '/home/op/proj', name: 'api' })
    expect(spawned).toHaveLength(1)
  })

  it('the API create resolves its session id at once: the binding is minted before launchAndSpawn returns', async () => {
    const { hub } = rig()
    const { terminalId } = hub.launchSeam().requestLaunch({ cwd: '/home/op/proj', name: 'api' })
    await expect(hub.launchSeam().awaitSessionId(terminalId, 50)).resolves.toBe(
      hub.sessionIdForTerminal(terminalId)
    )
  })

  it('consumeFirstOpen is true once for a spawned terminal, never for another', () => {
    const { hub } = rig()
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'x' })
    expect(hub.consumeFirstOpen(terminalId)).toBe(true)
    expect(hub.consumeFirstOpen(terminalId)).toBe(false)
    expect(hub.consumeFirstOpen('other')).toBe(false)
  })

  it('clearTerminals forgets the desktop size, the first-open marks and every companion entry', () => {
    const stopped: string[] = []
    const companions = {
      terminalIds: () => ['launch-1:shell'],
      stopFor: (parent: string) => stopped.push(parent)
    }
    const { hub, spawned } = rig({ companions })
    hub.noteDesktopSize(90, 25)
    const { terminalId } = hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'x' })
    hub.clearTerminals()
    expect(stopped).toEqual(['launch-1'])
    expect(hub.consumeFirstOpen(terminalId)).toBe(false)
    hub.launchAndSpawn({ cwd: '/home/op/proj', name: 'y' })
    expect(spawned.at(-1)).toMatchObject({ cols: 120, rows: 40 })
  })
})
