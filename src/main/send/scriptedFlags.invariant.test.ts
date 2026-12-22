// Invariant I3 of scripted sessions (spec 2026-12-21 "Invariants" and "States and events" M2,
// approved by the owner at approve-spec). Owner tasks: Task 6 (the flags through launch, card and
// records) for the first describe; Task 7 (the sessions MCP server's spawn extras) for the second.
// I3: `scripted` and `canSend` survive `/clear`, Reopen, archive then Resume, and a crash then
// Resume (the live record), for desktop, phone and API launches; an old Past record loads with
// both off. Every launch runs through the REAL door, the REAL launch service and the REAL hub (a
// fake pty only): `/clear` is a hook POST under a new id that the exact pid proof adopts
// (`adoptCard`), Reopen is `hub.respawnDead` on the durable override, archive is
// `buildPastSessionRecord`, the crash is the live record `createLivePastSessions` writes, and
// Resume is `openPastSession` into a fresh hub (the next start). `canSend` is observed as what the
// spawn factory got (R12: its 9th argument, read off the durable override on every spawn), and
// (Task 7) as the sessions MCP config `sessionsSpawnExtras` gives for that value (R9).
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { request as httpRequest } from 'node:http'
import type { PastSession } from '../../shared/schemas/pastSession'
import { PastSessionSchema } from '../../shared/schemas/pastSession'
import type { Session } from '../../shared/schemas/session'
import type { Template } from '../../shared/schemas/template'
import { resolveTemplatePrompt } from '../../shared/prompt/templatePrompt'
import { promptVersion } from '../api/templateLaunch'
import { makeFakeContext } from '../api/testSupport'
import { sessionsCreateCommand } from '../api/commands/sessionsCreate'
import { sessionsLaunchCommand } from '../remote/commands/sessionsLaunch'
import { handleLaunchFromTemplate } from '../ipc/launchFromTemplateIpc'
import { createHookChannel, type HookChannel } from '../hooks/hookChannel'
import { createLaunchService, type LaunchRequest, type LaunchService } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { openPastSession } from '../pty/pastSessionOpen'
import { buildPastSessionRecord } from '../persistence/pastSessionRecord'
import { createLivePastSessions } from '../persistence/livePastSessions'
import { createSessionTokens } from '../mcp/sessionTokens'
import { createSessionHub, type SessionHub, type SessionHubDeps } from '../hub/sessionHub'
import { sessionsSpawnExtras } from './sessionsLaunch'

const CWD = '/work/proj'
const NEW_ID = 'bbbbbbbb-0000-4000-8000-000000000001'

const BASE: Template = {
  id: 'tpl',
  name: 'orchestrated',
  cwd: CWD,
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: 'Look around',
  params: [],
  promptShortcutId: null,
  favorite: false
}
const SCRIPTED: Template = { ...BASE, scripted: true, canSend: true }
/** A record an older build wrote: neither key. */
const OLD_RECORD = {
  id: 'cccccccc-0000-4000-8000-000000000001',
  name: 'old',
  cwd: CWD,
  workspaceId: 'ws-active',
  tagIds: [],
  launchedAt: 1,
  endedAt: 2
}

// ── the real hub, on a real launch service and an ephemeral hook port, with a fake pty ──────────

interface Rig {
  hub: SessionHub
  launchService: LaunchService
  hookChannel: HookChannel
  port: number
  /** Live ptys: `respawnDead` needs the terminal gone first. */
  alive: Set<string>
  /** The id claude's own session record names under the pty (the exact `/clear` proof). */
  claim: (sessionId: string | null) => void
  /** Every spawn the launch service composed, in order: the id it ran as and the `canSend` the
   *  spawn factory got (R12: read off the override on every spawn). */
  spawns: SpawnSeen[]
}

interface SpawnSeen {
  sessionId: string
  canSend: boolean
}

const hubs: SessionHub[] = []
afterEach(() => {
  for (const hub of hubs.splice(0)) hub.dispose()
})

async function startRig(): Promise<Rig> {
  const launchedSet = createLaunchedSet()
  let n = 0
  const launchService = createLaunchService({
    launchedSet,
    isDirectory: () => true,
    spawn: (sessionId, _name, _flags, _prompt, _resume, _goal, _previous, _launch, canSend) => {
      spawns.push({ sessionId, canSend })
      return { file: '/bin/true', args: [sessionId] }
    },
    newTerminalId: () => `launch-${++n}`,
    newSessionId: () => `aaaaaaaa-0000-4000-8000-00000000000${++n}`
  })
  const alive = new Set<string>()
  const spawns: SpawnSeen[] = []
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
    livePastSessions: { onSession: vi.fn(), notePath: vi.fn(), onRemoved: vi.fn() },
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
  return {
    hub,
    launchService,
    hookChannel,
    port,
    alive,
    claim: (id) => (claimed = id),
    spawns
  }
}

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

// ── the three doors: each returns the LaunchRequest its real handler built ──────────────────────

type Door = (template: Template) => Promise<LaunchRequest>

const desktopDoor: Door = (template) =>
  Promise.resolve(
    handleLaunchFromTemplate(
      { templateId: template.id, name: 'n', prompt: { kind: 'skip' } },
      {
        templates: { get: (id: string) => (id === template.id ? template : null) },
        shortcuts: { list: () => [] }
      }
    )
  )

const phoneDoor: Door = async (template) => {
  const f = makeFakeContext({ templates: [template], recentFolders: ['/work/phone'] })
  await sessionsLaunchCommand.handler?.(f.ctx, {
    params: {},
    query: {},
    body: {
      templateId: template.id,
      name: 'n',
      folder: { recent: '/work/phone' },
      prompt: { kind: 'skip', promptVersion: promptVersion(resolveTemplatePrompt(template, [])) }
    }
  })
  return onlyLaunch(f.hubLaunches)
}

const apiDoor: Door = async (template) => {
  const f = makeFakeContext({ templates: [template] })
  await sessionsCreateCommand.handler?.(f.ctx, {
    params: {},
    query: {},
    body: { templateId: template.id, name: 'n', args: [] }
  })
  return onlyLaunch(f.launcher.launches)
}

function onlyLaunch(launches: readonly LaunchRequest[]): LaunchRequest {
  expect(launches).toHaveLength(1)
  const [req] = launches
  if (req === undefined) throw new Error('the door launched nothing')
  return req
}

// ── the four paths: each ends on the card and the launch override the operator then has ─────────

interface Landed {
  rig: Rig
  terminalId: string
  card: Session | undefined
  /** The last spawn of the rig (each rig runs one terminal): what the live pty was started with. */
  spawn: SpawnSeen | undefined
  /** The id that spawn must have run as: the card's, or before a `/clear` the id it replaced. */
  spawnedAs: string
}

function landed(rig: Rig, terminalId: string, cardId: string | null, spawnedAs: string): Landed {
  return {
    rig,
    terminalId,
    card: cardId === null ? undefined : rig.hub.getSession(cardId),
    spawn: rig.spawns[rig.spawns.length - 1],
    spawnedAs
  }
}

/** main's answer to "may this session send" (the record's `canSend`): did the spawn that ran this
 *  id get `canSend` (the spawn that, in production, minted the sessions MCP grant). */
function couldSendIn(rig: Rig): (sessionId: string) => boolean {
  return (sessionId) => rig.spawns.some((s) => s.sessionId === sessionId && s.canSend)
}

async function launched(req: LaunchRequest): Promise<Landed> {
  const rig = await startRig()
  const { terminalId } = rig.hub.launchAndSpawn(req)
  const id = rig.hub.sessionIdForTerminal(terminalId)
  return landed(rig, terminalId, id, id ?? '')
}

/** `/clear`: claude reports a new id from the same pty; the exact pid proof adopts the card. */
async function afterClear(req: LaunchRequest): Promise<Landed> {
  const { rig, terminalId } = await launched(req)
  const oldId = rig.hub.sessionIdForTerminal(terminalId) ?? ''
  const token = rig.hookChannel.mint({ sessionId: oldId })
  rig.claim(NEW_ID)
  await postHook(rig.port, `/h/${token}/`, {
    session_id: NEW_ID,
    hook_event_name: 'UserPromptSubmit',
    cwd: CWD
  })
  expect(rig.hub.sessionIdForTerminal(terminalId)).toBe(NEW_ID)
  // No spawn happens on `/clear`: the pty the card keeps is the one first spawned under `oldId`.
  return landed(rig, terminalId, NEW_ID, oldId)
}

/** Reopen: the pty died; the dead pane re-spawns from the durable launch override. */
async function afterReopen(req: LaunchRequest): Promise<Landed> {
  const { rig, terminalId } = await launched(req)
  const firstId = rig.hub.sessionIdForTerminal(terminalId)
  rig.alive.delete(terminalId)
  expect(rig.hub.respawnDead(terminalId)).toBe('ok')
  const id = rig.hub.sessionIdForTerminal(terminalId)
  expect(id).not.toBe(firstId)
  expect(rig.spawns).toHaveLength(2)
  return landed(rig, terminalId, id, id ?? '')
}

/** Resume a record through `openPastSession`, into a fresh hub (the next start). */
async function resumed(record: PastSession): Promise<Landed> {
  const stored = PastSessionSchema.parse(JSON.parse(JSON.stringify(record)))
  const rig = await startRig()
  const out = openPastSession(
    { id: stored.id },
    {
      get: (id) => (id === stored.id ? stored : null),
      isDirectory: () => true,
      isLive: () => false,
      hasTranscript: () => true,
      runningElsewhere: () => false,
      tagExists: () => true,
      launch: (r) => rig.hub.launchAndSpawn(r)
    }
  )
  expect(out).toMatchObject({ ok: true })
  const terminalId = out.ok ? out.terminalId : ''
  return landed(rig, terminalId, stored.id, stored.id)
}

/** Archive: the card leaves the board; its record is built by the one record builder. */
async function afterArchiveResume(req: LaunchRequest): Promise<Landed> {
  const { rig, card } = await launched(req)
  if (card === undefined) throw new Error('no card to archive')
  return resumed(buildPastSessionRecord(card, 2_000, false, couldSendIn(rig)(card.id)))
}

/** Crash: the app died with the card up; the live record is the only record left. */
async function afterCrashResume(req: LaunchRequest): Promise<Landed> {
  const { rig, card } = await launched(req)
  if (card === undefined) throw new Error('no card to record')
  const written: PastSession[] = []
  const live = createLivePastSessions({
    store: () => ({ markLive: (r) => written.push(r), dropLive: () => undefined }),
    now: () => 2_000,
    couldMarkDone: () => false,
    couldSend: couldSendIn(rig)
  })
  live.onSession(card)
  const record = written[written.length - 1]
  if (record === undefined) throw new Error('no live record written')
  return resumed(record)
}

const DOORS: Array<{ door: string; launch: Door }> = [
  { door: 'desktop', launch: desktopDoor },
  { door: 'phone', launch: phoneDoor },
  { door: 'API', launch: apiDoor }
]
const PATHS: Array<{ path: string; follow: (req: LaunchRequest) => Promise<Landed> }> = [
  { path: '/clear', follow: afterClear },
  { path: 'Reopen', follow: afterReopen },
  { path: 'archive then Resume', follow: afterArchiveResume },
  { path: 'crash then Resume', follow: afterCrashResume }
]
const TABLE = DOORS.flatMap((d) => PATHS.map((p) => ({ ...d, ...p })))

describe('I3 (Task 6): scripted and canSend survive every path, from every door', () => {
  it.each(TABLE)(
    '$door launch, $path: the card is scripted and its launch can send',
    async (row) => {
      const end = await row.follow(await row.launch(SCRIPTED))
      expect(end.card?.scripted).toBe(true)
      expect(end.spawn).toEqual({ sessionId: end.spawnedAs, canSend: true })
    }
  )

  it.each(DOORS)('$door launch of a template without the flags: neither is on', async (row) => {
    const end = await launched(await row.launch(BASE))
    expect(end.card).not.toHaveProperty('scripted')
    expect(end.spawn).toEqual({ sessionId: end.spawnedAs, canSend: false })
  })

  it('an old Past record without the keys loads with neither, and resumes unscripted', async () => {
    const old = PastSessionSchema.parse(OLD_RECORD)
    expect(old).not.toHaveProperty('scripted')
    expect(old).not.toHaveProperty('canSend')
    const end = await resumed(old)
    expect(end.card).not.toHaveProperty('scripted')
    expect(end.spawn).toEqual({ sessionId: end.spawnedAs, canSend: false })
  })
})

// ── Task 7: the spawn a landed card runs under gets the sessions MCP server iff it can send ─────

const SEND_TOOL = 'mcp__claude-watcher-sessions__send_to_session'

/** The sessions part of the spawn the landed pty was started with, from the `canSend` that spawn
 *  got (R12), as the production spawn factory passes it on (R9). */
function sessionsExtrasFor(end: Landed): {
  mcpConfigPath: string | null
  allowedTools: string | null
} {
  return sessionsSpawnExtras(
    {
      hookListening: () => true,
      tokens: createSessionTokens<{ sessionId: string }>(),
      configs: { write: (sessionId) => `/mcp/${sessionId}.json`, remove: () => undefined },
      url: 'http://127.0.0.1:1/mcp/sessions',
      log: () => undefined
    },
    end.spawn?.sessionId ?? '',
    null,
    end.spawn?.canSend === true
  )
}

describe('I3 (Task 7): every landed scripted card spawns with the sessions MCP server', () => {
  it.each(TABLE)(
    '$door launch, $path: the spawn gets the config and the send tool',
    async (row) => {
      const extras = sessionsExtrasFor(await row.follow(await row.launch(SCRIPTED)))
      expect(extras.mcpConfigPath).not.toBeNull()
      expect(extras.allowedTools?.split(',')).toContain(SEND_TOOL)
    }
  )

  it.each(DOORS)(
    '$door launch of a template without the flags: no config, no tool',
    async (row) => {
      const extras = sessionsExtrasFor(await launched(await row.launch(BASE)))
      expect(extras).toEqual({ mcpConfigPath: null, allowedTools: null })
    }
  )

  it('an old Past record resumes with no config and no tool', async () => {
    const extras = sessionsExtrasFor(await resumed(PastSessionSchema.parse(OLD_RECORD)))
    expect(extras).toEqual({ mcpConfigPath: null, allowedTools: null })
  })
})
