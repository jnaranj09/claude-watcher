// Programmatic API — the command registry. Every action is ONE object; the router (apiServer.ts)
// and the OpenAPI document (openapi.ts) are both generated from `apiCommands`, so adding an
// action is one file + one entry + one test. Handlers are declared with METHOD syntax on purpose:
// TypeScript checks methods bivariantly, which is what lets a concrete ApiCommand<{id:string},…>
// sit in a list typed AnyApiCommand.
import type { ZodType } from 'zod'
import type { CH } from '../../shared/ipc/contract'
import type { ApiErrorCode, RemoteOnlyErrorCode } from '../../shared/schemas/api'
import type { TemplatesStore } from '../persistence/templates'
import type { ShortcutsStore } from '../persistence/shortcuts'
import type { WorkspacesStore } from '../persistence/workspaces'
import type { SessionHub } from '../hub/sessionHub'
import type { PastSession } from '../../shared/schemas/pastSession'
import type { PastSessionOpenOutcome } from '../pty/pastSessionOpen'
import type { ChatService } from '../chat/chatPage'
import type { ApiSeam } from './apiSeam'
import type { TagToggle } from '../../shared/schemas/tag'
import type { TagToggleResult } from '../tags/tagToggle'
import type { SendToSession } from '../send/guardedSend'
import type { PhoneSendResult } from '../send/sendWiring'
import type { StopResult } from '../send/stopTurn'

export type ApiOk<O> = { ok: true; status: 200 | 201 | 202; body: O }
export type ApiErr = {
  ok: false
  status: 400 | 401 | 403 | 404 | 405 | 409 | 413 | 500 | 503 | 504
  /** An HTTP code, or one only the remote commands answer (`REMOTE_ONLY_ERROR_CODES`). */
  code: ApiErrorCode | RemoteOnlyErrorCode
  /** The Zod issue PATH that failed — never the value that failed it. */
  path?: string
}
export type ApiResult<O> = ApiOk<O> | ApiErr

/** The SSE side of a response, owned by the server so a command never touches the socket. */
export interface SseSink {
  start(): void
  send(event: string, data: unknown, id: number): void
  end(): void
  onClose(cb: () => void): void
}

/** Everything a command may reach. Narrow on purpose: a command gets `get`/`list` on the template
 *  store, not `save` — the API is not a second write path into the operator's own config. */
export interface ApiContext {
  /** The session board: null while no window is attached (`sessions.list`, `.get`, `.events`). */
  seam(): ApiSeam | null
  /** The launch half of the seam. Main spawns the pty itself (spec 2026-11-25 §2), so a create
   *  needs no window; null only without a hub (SMOKE), where a create answers `no_window`. */
  launcher(): Pick<ApiSeam, 'requestLaunch' | 'awaitSessionId'> | null
  templates: Pick<TemplatesStore, 'get' | 'list'>
  /** The shortcuts a template's prompt may link to: read to resolve that prompt
   *  (`planTemplatePrompt`, `templates.list`), never written. */
  shortcuts: Pick<ShortcutsStore, 'list'>
  workspaces: Pick<WorkspacesStore, 'activeId' | 'get' | 'list'>
  claudeVersionAllowsLaunch(): boolean
  /** UX-11 — true iff `path` is an existing directory. Never throws; the path is never logged. */
  isDirectory(path: string): boolean
  /** SEC-6 — true only while THIS process's hook server is bound (`serverHealth.hookListening`).
   *  Without it a spawn gets no `--settings`, so a card could never move. */
  hooksListening(): boolean
  /** The session hub's reads and its one launch (spec 2026-11-25 §8): the phone's session list
   *  (`remoteSessions`), a launch with a folder of its own, the dead pane's `New session`. */
  hub: Pick<SessionHub, 'remoteSessions' | 'launchAndSpawn' | 'respawnDead' | 'hasSession'>
  /** Archive, delete, rename, seen: the functions the IPC handlers call (`sessions/sessionService.ts`),
   *  plus whether a terminal id is one main knows (live, or dead with its recipe). */
  sessionService: {
    knowsTerminal(terminalId: string): boolean
    archive(terminalId: string): void
    delete(terminalId: string, sessionId: string | null): void
    rename(id: string, name: string): void
    seen(id: string): void
  }
  /** The distinct project folders of live and archived sessions, newest first, at most 10: the
   *  only folders a phone may launch into besides a typed one. */
  recentFolders(): string[]
  /** Past sessions for the phone and the local API (`past.list`, `past.open` on both, through
   *  `api/pastSessions.ts`): the store's `list()` (live records and records of a missing workspace
   *  already hidden), and the desktop's own Open decision with the same seams
   *  `CH.pastSessionOpen` binds. No version gate inside `open`: `openPastSessionForCaller` gates. */
  pastSessions: {
    list(): PastSession[]
    open(id: string): PastSessionOpenOutcome
  }
  /** The phone's one tag write (`sessions.tag`, `past.tag`): one tag on or off per call, on a live
   *  card or an ended record, through `tags/tagToggle.ts` (bound by `tags/tagToggleContext.ts`).
   *  There is no tags store here on purpose: no command can create, rename, recolour or delete a
   *  tag, or write a whole set (I16). */
  tagToggle: {
    live(req: TagToggle): TagToggleResult
    past(req: TagToggle): TagToggleResult
  }
  /** The phone's Chat view (`chat.page`, `chat.item`): the chat service's two reads. A target
   *  names a terminal or a Past record id; main finds the transcript itself (I6). */
  chat: Pick<ChatService, 'page' | 'item'>
  /** The phone's Chat Send and Stop (`chat.send`, `chat.stop`), by terminal id: the send wiring's
   *  phone door (ADR 0006), which takes any card. Only those two commands may call it (guard
   *  `tests/main/phoneChatDoor.guard.test.ts`). */
  phoneChat: {
    send(terminalId: string, text: string): Promise<PhoneSendResult>
    stop(terminalId: string): Promise<StopResult>
  }
  /** `sessions.send` only: type one line into the scripted card of a session, through the ONE
   *  guarded send core behind main's session-id adapter (`send/sendWiring.ts`). */
  sendToSession: SendToSession
  now(): number
  spawnTimeoutMs: number
  /** Code-only log sink. */
  log(message: string): void
}

export interface ApiInput<P, Q, B> {
  params: P
  query: Q
  body: B
}

export interface ApiCommand<P, Q, B, O> {
  id: string
  /** Remote commands only: the desktop IPC channels (`CH` keys) this command matches. Optional,
   *  so the HTTP commands are unchanged. `tests/main/remoteMirrors.guard.test.ts` checks each key
   *  exists in `CH`. */
  mirrors?: ReadonlyArray<keyof typeof CH>
  method: 'GET' | 'POST'
  /** `/v1/sessions/{id}/events` — `{name}` segments become `params`. */
  path: string
  summary: string
  description?: string
  params: ZodType<P>
  query: ZodType<Q>
  /** null for a GET (no body is read). */
  body: ZodType<B> | null
  /** The success body's schema, validated AT SOURCE before the write; or the SSE marker. */
  output: ZodType<O> | 'text/event-stream'
  successStatus: 200 | 201 | 202
  /** For the OpenAPI document: every error status this command can answer. */
  errorStatuses: readonly number[]
  handler?(ctx: ApiContext, input: ApiInput<P, Q, B>): Promise<ApiResult<O>>
  /** SSE: return an ApiErr BEFORE `sink.start()` to answer JSON, or null once streaming. */
  stream?(ctx: ApiContext, input: ApiInput<P, Q, B>, sink: SseSink): Promise<ApiErr | null>
}
export type AnyApiCommand = ApiCommand<unknown, unknown, unknown, unknown>

/**
 * The ONE place the command generics are erased, so the router can hold a heterogeneous list.
 * Nothing unchecked reaches a handler because of it: the router re-parses each request with that
 * command's OWN `params`/`query`/`body` schemas before calling it, and validates the result
 * against its `output` schema before writing — the cast loses the compiler's knowledge, not the
 * runtime's.
 *
 * The command LIST is deliberately NOT here — `apiCommands` lives in `commands/index.ts`, because
 * every command imports `defineCommand` from this file and a list beside it would close the cycle.
 */
export function defineCommand<P, Q, B, O>(command: ApiCommand<P, Q, B, O>): AnyApiCommand {
  return command as AnyApiCommand
}
