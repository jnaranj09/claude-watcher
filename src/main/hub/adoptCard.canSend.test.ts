// Scripted sessions (ADR 0005, F18 Task 6): after a `/clear`, the new id's FIRST live record
// already carries `canSend`. `adoptCard` must move the launch binding before the re-keyed card's
// delta writes that record, or the record asks `canSendFor` about an id no launch holds yet.
// Real hub, real launch service, real live-record writer, ephemeral hook port, fake pty.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { request as httpRequest } from 'node:http'
import type { PastSession } from '../../shared/schemas/pastSession'
import { createHookChannel } from '../hooks/hookChannel'
import { createLaunchService, type LaunchService } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { createLivePastSessions } from '../persistence/livePastSessions'
import { createSessionHub, type SessionHub, type SessionHubDeps } from './sessionHub'

const CWD = '/work/proj'
const NEW_ID = 'bbbbbbbb-0000-4000-8000-000000000002'

const hubs: SessionHub[] = []
afterEach(() => {
  for (const hub of hubs.splice(0)) hub.dispose()
})

function postHook(port: number, path: string, body: unknown): Promise<number> {
  const text = JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      }
    )
    req.on('error', reject)
    req.end(text)
  })
}

async function rig(): Promise<{
  hub: SessionHub
  port: number
  hookChannel: ReturnType<typeof createHookChannel>
  claim: (id: string) => void
  written: PastSession[]
}> {
  const launchedSet = createLaunchedSet()
  let n = 0
  const launchService: LaunchService = createLaunchService({
    launchedSet,
    isDirectory: () => true,
    spawn: (sessionId) => ({ file: '/bin/true', args: [sessionId] }),
    newTerminalId: () => `launch-${++n}`,
    newSessionId: () => `aaaaaaaa-0000-4000-8000-00000000000${++n}`
  })
  const written: PastSession[] = []
  const livePastSessions = createLivePastSessions({
    store: () => ({ markLive: (r) => written.push(r), dropLive: () => undefined }),
    now: () => 1_000,
    couldMarkDone: () => false,
    couldSend: (id) => launchService.canSendFor(id)
  })
  const alive = new Set<string>()
  let claimed: string | null = null
  const follows = {
    rebind: vi.fn(),
    forget: vi.fn(),
    revoke: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn()
  }
  const hookChannel = createHookChannel()
  let hub: SessionHub | null = null
  let bound: (port: number) => void = () => {}
  const listening = new Promise<number>((resolve) => (bound = resolve))
  const deps = {
    hookPort: 0,
    onHookListening: (port: number) => bound(port),
    now: () => 1_000,
    isSessionLive: (id: string) => hub?.getSession(id) !== undefined,
    hookChannel,
    hookSettingsFiles: follows,
    launchedSet,
    sessionSetup: { accept: () => true, rebind: vi.fn(), forget: vi.fn() },
    livePastSessions,
    orphanRegistry: { claim: () => null, clear: vi.fn() },
    processSessions: {
      currentSessionIdsUnder: () => (claimed === null ? [] : [claimed]),
      parkedUnder: () => false
    },
    serverHealth: { hookBound: vi.fn(), hookFailed: vi.fn(), hookClosed: vi.fn() },
    getLaunchService: () => launchService,
    getTerminalManager: () => ({
      spawn: (terminalId: string) => (alive.add(terminalId), true),
      pidOf: (terminalId: string) => (alive.has(terminalId) ? 4242 : null),
      has: (terminalId: string) => alive.has(terminalId)
    }),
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
  hub = createSessionHub(deps as unknown as SessionHubDeps)
  hubs.push(hub)
  const port = await listening
  return { hub, port, hookChannel, claim: (id) => (claimed = id), written }
}

describe('/clear of a card that can send', () => {
  it("the new id's first live record already has canSend", async () => {
    const { hub, port, hookChannel, claim, written } = await rig()
    const { terminalId } = hub.launchAndSpawn({
      cwd: CWD,
      name: 'n',
      scripted: true,
      canSend: true
    })
    const oldId = hub.sessionIdForTerminal(terminalId) ?? ''
    const token = hookChannel.mint({ sessionId: oldId })
    claim(NEW_ID)
    await postHook(port, `/h/${token}/`, {
      session_id: NEW_ID,
      hook_event_name: 'UserPromptSubmit',
      cwd: CWD
    })
    expect(hub.sessionIdForTerminal(terminalId)).toBe(NEW_ID)
    const first = written.find((r) => r.id === NEW_ID)
    expect(first).toMatchObject({ scripted: true, canSend: true })
  })
})
