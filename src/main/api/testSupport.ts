// Programmatic API — the test doubles every command + server test builds its world from.
//
// NOT a `.test.ts` on purpose: a test file is not importable from another test file, and these
// doubles are shared by the command tests (Task 11), the server tests (Task 12) and the SSE tests
// (Task 13). It sits in the main tree so it typechecks under the same strict program as the code
// it doubles, and nothing in `src/main` imports it — the bundler's graph starts at `index.ts`, so
// it never reaches a build. (`src/__fixtures__/` is a separate top-level tree for the hook feed;
// it is not the precedent for a main-side double.)
//
// The fakes are DUMB on purpose: they hold arrays and hand them back. A command test that has to
// teach its double how to behave is testing the double.
import { request as httpRequest } from 'node:http'
import type { ApiSession } from '../../shared/schemas/api'
import type { Template } from '../../shared/schemas/template'
import type { Shortcut } from '../../shared/schemas/shortcut'
import type { Workspace } from '../../shared/schemas/workspace'
import type { RemoteSession } from '../../shared/remote/protocol'
import { LAUNCH_FOLDER_MISSING, type LaunchRequest } from '../pty/launchSession'
import type { PastSession } from '../../shared/schemas/pastSession'
import type { PastSessionOpenOutcome } from '../pty/pastSessionOpen'
import type { TagToggleResult } from '../tags/tagToggle'
import type { ChatItemOutcome, ChatPageOutcome, ChatRefusal } from '../chat/chatPage'
import type { PhoneSendResult } from '../send/sendWiring'
import type { StopResult } from '../send/stopTurn'
import type { AnyApiCommand, ApiContext } from './registry'
import { createApiEventHub, type ApiSeam, type ApiSessionEvent } from './apiSeam'
import { createApiServer, type ApiServer, type ApiServerOptions } from './apiServer'

export interface FakeSeam extends ApiSeam {
  sessions: ApiSession[]
  launches: LaunchRequest[]
  emit(event: ApiSessionEvent): void
  /** The session id awaitSessionId resolves with; null ⇒ reject spawn_timeout. */
  nextSessionId: string | null
  /** Live `onEvent` subscriptions. An SSE stream that drops its unsubscribe leaks HERE and
   *  nowhere else (a send on a dead sink is a silent no-op), so Task 13 asserts on it. */
  subscriberCount(): number
}

export function makeFakeSeam(sessions: ApiSession[] = []): FakeSeam {
  const hub = createApiEventHub(() => {})
  let subscribers = 0
  const seam: FakeSeam = {
    sessions,
    launches: [],
    nextSessionId: 'sess-1',
    emit: (e) => hub.emit(e),
    listSessions: () => [...seam.sessions],
    getSession: (id) => seam.sessions.find((s) => s.id === id) ?? null,
    subscriberCount: () => subscribers,
    onEvent: (cb) => {
      subscribers++
      const off = hub.onEvent(cb)
      // Idempotent: a double-unsubscribe must not drive the count negative, or a leak test
      // could be "passed" by unsubscribing twice.
      let done = false
      return () => {
        if (done) return
        done = true
        subscribers--
        off()
      }
    },
    requestLaunch: (req) => {
      seam.launches.push(req)
      return { terminalId: 'term-1', workspaceId: req.workspaceId ?? 'default' }
    },
    awaitSessionId: () =>
      seam.nextSessionId === null
        ? Promise.reject(new Error('spawn_timeout'))
        : Promise.resolve(seam.nextSessionId)
  }
  return seam
}

export interface FakeContextSeed {
  /** `null` ⇒ no window: `ctx.seam()` returns null and the board reads answer 503 `no_window`.
   *  A create does not: `ctx.launcher()` still launches (main spawns the pty itself). */
  seam: FakeSeam | null
  templates: Template[]
  /** What `ctx.shortcuts.list()` answers (a template's prompt may link to one). Default none. */
  shortcuts: Shortcut[]
  workspaces: Workspace[]
  activeWorkspaceId: string
  claudeOk: boolean
  /** What `ctx.isDirectory` answers for every path (UX-11). Default true. */
  folderExists: boolean
  /** What `ctx.hooksListening` answers (SEC-6). Default true. */
  hooksListening: boolean
  /** `null` ⇒ `ctx.launcher()` answers null (SMOKE builds no hub): a create answers 503
   *  `no_window`. Omitted: the seam, or a fake of its own. */
  launcher: null
  /** The phone's session list (`ctx.hub.remoteSessions`). Default none. */
  remoteSessions: RemoteSession[]
  /** `ctx.recentFolders()`. Default none. */
  recentFolders: string[]
  /** Terminal ids `ctx.sessionService.knowsTerminal` answers true for. Default none. */
  knownTerminals: string[]
  /** What `ctx.hub.respawnDead` answers. Default `ok`. */
  respawn: 'ok' | 'unknown_terminal' | 'not_dead' | 'spawn_failed'
  /** Session ids `ctx.hub.hasSession` answers true for. Default none. */
  knownSessions: string[]
  /** What `ctx.pastSessions.list()` answers. Default none. */
  pastSessions: PastSession[]
  /** What `ctx.pastSessions.open` answers; `throw_folder_missing` throws the launch service's
   *  own `folder_missing`, and an `Error` is thrown as given (any other launch failure).
   *  Default `not_found`. */
  openOutcome: PastSessionOpenOutcome | 'throw_folder_missing' | Error
  /** What `ctx.tagToggle.live` / `.past` answer. Default `session_not_found`. */
  liveTagOutcome: TagToggleResult
  pastTagOutcome: TagToggleResult
  /** What `ctx.chat.page` / `.item` answer. Default `session_not_found`. */
  chatPageOutcome: ChatPageOutcome
  chatItemOutcome: ChatItemOutcome
  /** What `ctx.phoneChat.send` / `.stop` answer. Default `session_not_live`. */
  phoneSendOutcome: PhoneSendResult
  phoneStopOutcome: StopResult
}

const CHAT_NOT_FOUND: ChatRefusal = { ok: false, status: 404, code: 'session_not_found' }

export function makeFakeContext(over: Partial<FakeContextSeed> = {}): {
  ctx: ApiContext
  seam: FakeSeam | null
  /** What `ctx.launcher()` hands out: the seam when there is one, else a fake of its own. */
  launcher: FakeSeam
  log: string[]
  /** The launches `ctx.hub.launchAndSpawn` received. */
  hubLaunches: LaunchRequest[]
  /** `ctx.sessionService` calls and `ctx.hub.respawnDead` calls, as `name:arg,arg`. */
  serviceCalls: string[]
  /** The record ids `ctx.pastSessions.open` received. */
  openCalls: string[]
  /** `ctx.tagToggle` calls, as `live:id,tagId,on` / `past:id,tagId,on`. */
  tagCalls: string[]
  /** `ctx.chat` calls, as `page:<target json>|<before>` / `item:<target json>|<itemId>`. */
  chatCalls: string[]
  /** `ctx.phoneChat` calls, as `send:<terminalId>|<text>` / `stop:<terminalId>`. */
  phoneChatCalls: string[]
} {
  // `?? makeFakeSeam()` would be wrong here: an EXPLICIT `seam: null` is the no-window case a
  // test is asking for, not an omission to be defaulted away.
  const seam = over.seam === undefined ? makeFakeSeam() : over.seam
  const launcher = seam ?? makeFakeSeam()
  const templates = over.templates ?? []
  const shortcuts = over.shortcuts ?? []
  const workspaces = over.workspaces ?? []
  const log: string[] = []
  const hubLaunches: LaunchRequest[] = []
  const serviceCalls: string[] = []
  const openCalls: string[] = []
  const tagCalls: string[] = []
  const chatCalls: string[] = []
  const phoneChatCalls: string[] = []
  const notFound: TagToggleResult = { ok: false, code: 'session_not_found' }
  const ctx: ApiContext = {
    seam: () => seam,
    launcher: () => (over.launcher === null ? null : launcher),
    templates: {
      get: (id) => templates.find((t) => t.id === id) ?? null,
      list: () => [...templates]
    },
    shortcuts: { list: () => [...shortcuts] },
    workspaces: {
      activeId: () => over.activeWorkspaceId ?? 'default',
      get: (id) => workspaces.find((w) => w.id === id) ?? null,
      list: () => [...workspaces]
    },
    claudeVersionAllowsLaunch: () => over.claudeOk ?? true,
    isDirectory: () => over.folderExists ?? true,
    hooksListening: () => over.hooksListening ?? true,
    hub: {
      remoteSessions: () => [...(over.remoteSessions ?? [])],
      launchAndSpawn: (req) => {
        hubLaunches.push(req)
        return { terminalId: 'term-1', workspaceId: req.workspaceId ?? 'default' }
      },
      respawnDead: (terminalId) => {
        serviceCalls.push(`respawn:${terminalId}`)
        return over.respawn ?? 'ok'
      },
      hasSession: (id) => (over.knownSessions ?? []).includes(id)
    },
    sessionService: {
      knowsTerminal: (id) => (over.knownTerminals ?? []).includes(id),
      archive: (id) => void serviceCalls.push(`archive:${id}`),
      delete: (id, sessionId) => void serviceCalls.push(`delete:${id},${sessionId ?? 'null'}`),
      rename: (id, name) => void serviceCalls.push(`rename:${id},${name}`),
      seen: (id) => void serviceCalls.push(`seen:${id}`)
    },
    recentFolders: () => [...(over.recentFolders ?? [])],
    pastSessions: {
      list: () => [...(over.pastSessions ?? [])],
      open: (id) => {
        openCalls.push(id)
        const outcome = over.openOutcome ?? { ok: false, code: 'not_found' }
        if (outcome === 'throw_folder_missing') throw new Error(LAUNCH_FOLDER_MISSING)
        if (outcome instanceof Error) throw outcome
        return outcome
      }
    },
    chat: {
      page: (target, before) => {
        chatCalls.push(`page:${JSON.stringify(target)}|${before ?? ''}`)
        return Promise.resolve(over.chatPageOutcome ?? CHAT_NOT_FOUND)
      },
      item: (target, itemId) => {
        chatCalls.push(`item:${JSON.stringify(target)}|${itemId}`)
        return Promise.resolve(over.chatItemOutcome ?? CHAT_NOT_FOUND)
      }
    },
    phoneChat: {
      send: (terminalId, text) => {
        phoneChatCalls.push(`send:${terminalId}|${text}`)
        return Promise.resolve(over.phoneSendOutcome ?? { ok: false, code: 'session_not_live' })
      },
      stop: (terminalId) => {
        phoneChatCalls.push(`stop:${terminalId}`)
        return Promise.resolve(over.phoneStopOutcome ?? { ok: false, code: 'session_not_live' })
      }
    },
    tagToggle: {
      live: (req) => {
        tagCalls.push(`live:${req.id},${req.tagId},${String(req.on)}`)
        return over.liveTagOutcome ?? notFound
      },
      past: (req) => {
        tagCalls.push(`past:${req.id},${req.tagId},${String(req.on)}`)
        return over.pastTagOutcome ?? notFound
      }
    },
    sendToSession: () => Promise.resolve({ ok: false, code: 'session_not_found' }),
    now: () => 1000,
    spawnTimeoutMs: 50,
    log: (m) => log.push(m)
  }
  return {
    ctx,
    seam,
    launcher,
    log,
    hubLaunches,
    serviceCalls,
    openCalls,
    tagCalls,
    chatCalls,
    phoneChatCalls
  }
}

/** The bearer every test sends. 64 hex-ish chars, the shape `apiToken.ts` mints. */
export const TEST_TOKEN = 'a'.repeat(64)

export interface TestServerOverrides {
  token?: string
  log?: (m: string) => void
  maxStreams?: number
  pingMs?: number
  publicRoutes?: ApiServerOptions['publicRoutes']
}

/**
 * Start the REAL `createApiServer` on an ephemeral port (127.0.0.1), resolving once it is
 * listening. Every server test drives the production listener — not a hand-copied handler — so
 * reverting a guard in `apiServer.ts` turns a test red.
 */
export function startTestServer(
  commands: readonly AnyApiCommand[],
  ctx: ApiContext,
  over: TestServerOverrides = {}
): Promise<{ server: ApiServer; url: string }> {
  return new Promise((resolve) => {
    const server = createApiServer({
      commands,
      context: ctx,
      // A GETTER, like production: a regenerate between two requests must be picked up by the
      // second one without restarting the server.
      token: () => over.token ?? TEST_TOKEN,
      port: 0,
      host: '127.0.0.1',
      log: over.log ?? ((): void => {}),
      ...(over.maxStreams !== undefined ? { maxStreams: over.maxStreams } : {}),
      ...(over.pingMs !== undefined ? { pingMs: over.pingMs } : {}),
      ...(over.publicRoutes !== undefined ? { publicRoutes: over.publicRoutes } : {}),
      onListening: (port) => resolve({ server, url: `http://127.0.0.1:${port}` })
    })
  })
}

export interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  text: string
}

export interface CallOptions {
  body?: string
  /** `undefined` ⇒ TEST_TOKEN; `null` ⇒ send no Authorization header at all. */
  token?: string | null
  rawBody?: Buffer
  /** Sets `Authorization` VERBATIM, overriding the bearer built from `token`. The only way to
   *  send another SCHEME — which is a branch of `bearerOk` a wrong token never reaches. */
  rawAuthorization?: string
}

/** One request, resolved once the response has ENDED. Never use it on an SSE route: a stream
 *  does not end (the SSE tests read the socket directly). */
export function call(
  url: string,
  method: string,
  path: string,
  opts: CallOptions = {}
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const headers: Record<string, string | number> = { 'content-type': 'application/json' }
    const token = opts.token === undefined ? TEST_TOKEN : opts.token
    if (token !== null) headers['authorization'] = `Bearer ${token}`
    if (opts.rawAuthorization !== undefined) headers['authorization'] = opts.rawAuthorization
    const payload = opts.rawBody ?? (opts.body !== undefined ? Buffer.from(opts.body) : undefined)
    if (payload !== undefined) headers['content-length'] = payload.length
    const req = httpRequest(
      { hostname: u.hostname, port: Number(u.port), path, method, headers },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8')
          })
        )
      }
    )
    req.on('error', reject)
    if (payload !== undefined) req.write(payload)
    req.end()
  })
}
