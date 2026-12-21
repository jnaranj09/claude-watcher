// The real hub on an ephemeral hook port, with one launched card (`ID`) bound to `TERMINAL` and every
// app-global dependency faked: the rig `soundGate.test.ts` and `remoteFeed.test.ts` share. Not a
// `.test.ts` (a test file cannot be imported from another); in `test/` so the source guards skip it.
import { vi } from 'vitest'
import { request as httpRequest } from 'node:http'
import type { Channel } from '../../../shared/ipc/contract'
import { launchedSession } from '../../../__fixtures__/fakeSessions'
import { createHookChannel } from '../../hooks/hookChannel'
import { createLaunchedSet } from '../../pty/launchedSet'
import { createSessionHub, type SessionHub, type SessionHubDeps } from '../sessionHub'
import type { WindowPort } from '../windowView'

export const TERMINAL = 't1'
export const ID = 'aaaaaaaa-0000-4000-8000-00000000000a'
/** The injected clock: 2026-11-25T10:00:00.000Z. */
const NOW = Date.UTC(2026, 10, 25, 10, 0, 0)

export function post(port: number, path: string, body: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      }
    )
    req.on('error', reject)
    req.end(body)
  })
}

export interface Rig {
  hub: SessionHub
  port: number
  token: string
  hookClosed: ReturnType<typeof vi.fn>
}

let live: SessionHub | null = null
/** Dispose the hub `startHub` built last (call from `afterEach`). */
export function disposeHub(): void {
  live?.dispose()
  live = null
}

/** The hub on an ephemeral port, its hook listener up, with one launched card (`ID`) on the board.
 *  `over` replaces any dependency. */
export async function startHub(over: Record<string, unknown> = {}): Promise<Rig> {
  const hookChannel = createHookChannel()
  const launchService = {
    sessionIdFor: (t: string) => (t === TERMINAL ? ID : null),
    terminalIdFor: (s: string) => (s === ID ? TERMINAL : null)
  }
  const token = hookChannel.mint({ sessionId: ID })
  const launchedSet = createLaunchedSet()
  launchedSet.add(ID)
  const hookClosed = vi.fn()
  let bound: (port: number) => void = () => {}
  const listening = new Promise<number>((r) => (bound = r))
  /** What follows a card on `/clear` (cardState.ts `moveCardState`) and goes with it on removal
   *  (`dropCardState`). */
  const follows = {
    rebind: vi.fn(),
    forget: vi.fn(),
    revoke: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn()
  }
  const deps = {
    hookPort: 0,
    onHookListening: (port: number) => bound(port),
    now: () => NOW,
    isSessionLive: (id: string) => id === ID,
    hookChannel,
    hookSettingsFiles: follows,
    launchedSet,
    sessionSetup: { accept: () => true, rebind: vi.fn(), forget: vi.fn() },
    livePastSessions: { onSession: vi.fn(), notePath: vi.fn(), onRemoved: vi.fn() },
    orphanRegistry: { claim: () => null, clear: vi.fn() },
    processSessions: {},
    serverHealth: { hookBound: vi.fn(), hookFailed: vi.fn(), hookClosed },
    getLaunchService: () => launchService,
    getTerminalManager: () => null,
    getShellCompanions: () => null,
    getSettingsStore: () => null,
    getTagsStore: () => null,
    getPastSessionsStore: () => null,
    requireWorkspacesStore: () => {
      throw new Error('no workspaces store in this test')
    },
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
    },
    ...over
  }
  const hub = createSessionHub(deps as unknown as SessionHubDeps)
  live = hub
  const port = await listening
  hub.upsertLaunched(launchedSession(ID))
  return { hub, port, token, hookClosed }
}

/** A window port that records every push. */
export function fakeWindow(): { port: WindowPort; sent: Array<[Channel, unknown]> } {
  const sent: Array<[Channel, unknown]> = []
  return {
    sent,
    port: {
      send: (channel, payload) => sent.push([channel, payload]),
      raise: vi.fn(),
      isDestroyed: () => false,
      isFocused: () => false
    }
  }
}
