// The per-socket remote session (spec 2026-11-25 §7): what each JSON frame from the paired phone
// means, and what main sends back. The TRANSPORT (auth, `maxPayload`, the WebSocket ping every 20 s,
// the stale close, the revoke-close) is `remoteServer.ts`: its stale timer is reset by any frame or
// pong, so nothing here keeps a timer of its own for that, and a frame from a revoked phone never
// reaches this file (`closeAll` removes the 'message' listeners before `close()`, T-P1).
//
// Per socket: `hello` (version check) → `welcome` → `state.snapshot`, then `state.delta` for each
// board delta the desktop board also gets and `alert` for each session that enters Needs you and
// for each desktop reminder of it (unless the phone is viewing it). `files.offers` (the offer
// list, at most `OFFERS_FRAME_MAX`, newest first) follows the snapshot and is sent again on every
// offer-store change. `tags` (the
// whole tag list, at most `TAGS_FRAME_MAX`) follows `files.offers` and is sent again on every
// tags-store change. `past.changed` (no payload) says the Past store's listed records changed;
// `chat.changed { terminalId }` says a live session's transcript grew (`hub.onTranscriptGrow`; a
// session with no terminal sends nothing). Each is coalesced per socket by a keyed coalescer
// (`coalescer.ts`): `past.changed` on one fixed key (`PAST_CHANGED_WINDOW_MS`), `chat.changed` keyed
// by terminal id, each terminal with its own window (`CHAT_CHANGED_WINDOW_MS`). `chat.activity
// { terminalId, quietMs }` comes from the socket's own watch of the terminal it views
// (`chat/activityWatch.ts`). The pushes write
// nothing; rpc commands run through `runRpc` may. `view` attaches the phone as a remote sink on one terminal (snapshot, then
// output; the phone owns the pty size while it views it), `input` types into the viewed terminal
// with `source: 'phone'`, `rpc` runs a remote command.
//
// NEVER-LOG-THE-VALUE: only `code=` lines with a PATH — never a frame, terminal bytes, an input,
// a session name or a command's content. No `electron` import (layers guard): the hub, the
// terminal manager, the commands and their context are injected.
import type { RawData } from 'ws'
import {
  CLOSE_VERSION,
  MainFrameSchema,
  PhoneFrameSchema,
  PROTOCOL_VERSION,
  REMOTE_ERROR_CODES,
  RemoteDeltaSchema,
  TAGS_FRAME_MAX,
  type MainFrame,
  type PhoneFrame,
  type RemoteErrorCode
} from '../../shared/remote/protocol'
import { REMOTE_TERMS } from '../../shared/copy/remoteTerms'
import { CHAT_CHANGED_WINDOW_MS } from '../../shared/remote/chat'
import { OFFERS_FRAME_MAX } from '../../shared/remote/files'
import type { Tag } from '../../shared/schemas/tag'
import { tagsInDrawOrder } from '../../shared/tags/tagScope'
import type { AnyApiCommand, ApiContext } from '../api/registry'
import type { ActivityWatch } from '../chat/activityWatch'
import type { OfferStore } from '../files/types'
import type { PastSessionsStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import type { SessionHub } from '../hub/sessionHub'
import type { TerminalManager } from '../pty/terminalManager'
import { createRemoteSink, REMOTE_HIGH_MARK, REMOTE_LOW_MARK } from '../pty/terminalSinks'
import { createKeyedCoalescer } from './coalescer'

const LOG = '[claude-watcher][remote]'

/** How often a stalled sink on a quiet pty is asked whether its socket has drained. */
export const REMOTE_POLL_MS = 250

/** The `past.changed` window per socket: the first change of a quiet period sends at once and opens
 *  it; changes inside it send ONE more frame when it ends (spec 2026-12-10 "Wire", I9). */
export const PAST_CHANGED_WINDOW_MS = 250

/** The one key of the `past.changed` coalescer. */
const PAST_KEY = 'past'

/** The part of a `ws` socket the session uses (so a test can pass a plain fake). */
export interface RemoteSocketLike {
  readonly OPEN: number
  readonly readyState: number
  readonly bufferedAmount: number
  send(data: string): void
  close(code?: number): void
  on(event: 'message', cb: (data: RawData, isBinary: boolean) => void): unknown
  on(event: 'close', cb: () => void): unknown
}

export interface RemoteSessionDeps {
  hub: Pick<
    SessionHub,
    | 'remoteSessions'
    | 'onBoardEvent'
    | 'onRaised'
    | 'onReminded'
    | 'onTranscriptGrow'
    | 'setRemoteViewer'
    | 'terminalIdFor'
    | 'sessionIdForTerminal'
  >
  terminals: Pick<
    TerminalManager,
    'attachSink' | 'detach' | 'pollSinks' | 'has' | 'sizeOwnerOf' | 'input'
  >
  /** `remoteCommands`. */
  commands: readonly AnyApiCommand[]
  context: ApiContext
  appVersion: string
  /** The offers claude made: sent as `files.offers` after the snapshot and on each change. */
  offers?: Pick<OfferStore, 'list' | 'onChange'>
  /** The tag list: sent as `tags` after `files.offers` and on each change. Read only. */
  tags?: Pick<TagsStore, 'list' | 'onChange'>
  /** The Past store's change signal: sent as `past.changed`, coalesced. Read only. */
  pastSessions?: Pick<PastSessionsStore, 'onChange'>
  /** Builds one socket's activity watch: its frames are sent as `chat.activity`. Absent: none. */
  activity?: (send: (terminalId: string, quietMs: number | null) => void) => ActivityWatch
  /** A `hello` arrived: the device's `lastSeenAt` is written (the remote state is pushed). */
  onHello?: () => void
  log?: (message: string) => void
  /** Test knob; defaults to `REMOTE_POLL_MS`. */
  pollMs?: number
}

export type ParsedFrame = { ok: true; frame: PhoneFrame } | { ok: false; path: string }

/** One text frame → a phone frame, or the issue PATH that failed (never the value). */
export function parseFrame(text: string): ParsedFrame {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, path: '(root)' } // value-free: a SyntaxError message embeds a window of the text
  }
  const r = PhoneFrameSchema.safeParse(raw)
  if (r.success) return { ok: true, frame: r.data }
  return { ok: false, path: issuePath(r.error) }
}

function textOf(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  return data.toString('utf8')
}

type RpcFrame = Extract<PhoneFrame, { type: 'rpc' }>
type RpcOutcome =
  | { ok: true; output: unknown }
  | { ok: false; status: number; code: RemoteErrorCode; path?: string }

const rpcFail = (status: number, code: RemoteErrorCode, path?: string): RpcOutcome => ({
  ok: false,
  status,
  code,
  ...(path !== undefined ? { path } : {})
})

/** The command's own schemas over the frame's params, query and body: the parsed input, or the
 *  issue PATH that failed (never the value). */
function parseRpcInput(
  command: AnyApiCommand,
  input: RpcFrame['input']
):
  | { ok: true; input: { params: unknown; query: unknown; body: unknown } }
  | { ok: false; path: string } {
  const params = command.params.safeParse(input.params ?? {})
  if (!params.success) return { ok: false, path: issuePath(params.error) }
  const query = command.query.safeParse(input.query ?? {})
  if (!query.success) return { ok: false, path: issuePath(query.error) }
  if (command.body === null) {
    return { ok: true, input: { params: params.data, query: query.data, body: undefined } }
  }
  const body = command.body.safeParse(input.body ?? {})
  if (!body.success) return { ok: false, path: issuePath(body.error) }
  return { ok: true, input: { params: params.data, query: query.data, body: body.data } }
}

/** The first issue's path, never its value. */
function issuePath(error: { issues: ReadonlyArray<{ path: PropertyKey[] }> }): string {
  return (error.issues[0]?.path ?? []).map(String).join('.') || '(root)'
}

/** One `rpc`: find the command, check its input, run it, validate its output AT SOURCE (as the HTTP
 *  router does). A throw is dropped by value: it can quote a path or a name. */
async function runRpc(
  deps: RemoteSessionDeps,
  log: (message: string) => void,
  frame: RpcFrame
): Promise<RpcOutcome> {
  const command = deps.commands.find((c) => c.id === frame.command)
  if (command === undefined) return rpcFail(404, 'unknown_command')
  const input = parseRpcInput(command, frame.input)
  if (!input.ok) {
    log(`${LOG} code=invalid_request command=${command.id} path=${input.path}`)
    return rpcFail(400, 'invalid_request', input.path)
  }
  if (command.handler === undefined || command.output === 'text/event-stream') {
    log(`${LOG} code=command_misconfigured command=${command.id}`)
    return rpcFail(500, 'internal')
  }
  try {
    const result = await command.handler(deps.context, input.input)
    if (!result.ok) {
      const code = REMOTE_ERROR_CODES.find((c) => c === result.code)
      if (code === undefined) {
        // A command answered a code the wire does not list: the phone gets `internal`. The test
        // `errorCodes.test.ts` keeps this unreachable; the line says which command if it happens.
        log(`${LOG} code=error_code_unlisted command=${command.id} answered=${result.code}`)
        return rpcFail(result.status, 'internal', result.path)
      }
      return rpcFail(result.status, code, result.path)
    }
    const output = command.output.safeParse(result.body)
    if (output.success) return { ok: true, output: output.data }
    log(`${LOG} code=output_invalid command=${command.id}`)
    return rpcFail(500, 'internal')
  } catch {
    log(`${LOG} code=rpc_handler_threw command=${command.id}`)
    return rpcFail(500, 'internal')
  }
}

/** The `tags` frame's order: every workspace's draw order joined, each tag once. So global tags
 *  come first, then each workspace's own, workspaces in first-seen catalog order: over the cap, the
 *  ones cut are the last workspace's last tags, never a global one. */
function tagsFrameOrder(tags: readonly Tag[]): Tag[] {
  const workspaceIds = [
    ...new Set(tags.flatMap((t) => (t.workspaceId === null ? [] : [t.workspaceId])))
  ]
  const orders =
    workspaceIds.length === 0
      ? [tags.filter((t) => t.workspaceId === null)]
      : workspaceIds.map((w) => tagsInDrawOrder(tags, w))
  const byId = new Map<string, Tag>()
  for (const t of orders.flat()) if (!byId.has(t.id)) byId.set(t.id, t)
  return [...byId.values()]
}

/**
 * The `attach` callback `createRemoteServer` calls with each accepted socket. One device at a time,
 * so one viewer slot is shared by every socket: only the socket that set the viewer clears it on
 * close (a reconnecting phone's new socket must not lose its view to the old socket's late close).
 */
export function createRemoteSessions(
  deps: RemoteSessionDeps
): (socket: RemoteSocketLike, device: { id: string; name: string }) => void {
  const log = deps.log ?? ((m: string): void => console.warn(m))
  const pollMs = deps.pollMs ?? REMOTE_POLL_MS
  /** The socket whose `view` the hub's remote viewer currently shows. */
  let viewerOwner: object | null = null
  /** Sink ids are per socket: an old socket's late close detaches only its own sink. */
  let sinkSeq = 0
  /** The socket that last said hello: the device's one live session. A newer hello retires it. */
  let live: { retire(): void } | null = null

  return (socket, device) => {
    const self = {}
    const me = { retire: (): void => retire() }
    let greeted = false
    let off: Array<() => void> = []
    let viewing: string | null = null
    let poll: NodeJS.Timeout | null = null
    const sinkId = `remote-${device.id}-${++sinkSeq}`
    /** `past.changed` (one key) and `chat.changed` (one key per terminal id). Disposed on close. */
    const pastChanges = createKeyedCoalescer(PAST_CHANGED_WINDOW_MS, () =>
      send({ type: 'past.changed' })
    )
    const chatChanges = createKeyedCoalescer(CHAT_CHANGED_WINDOW_MS, (terminalId) =>
      send({ type: 'chat.changed', terminalId })
    )
    let retired = false
    const activity = deps.activity?.((terminalId, quietMs) =>
      send({ type: 'chat.activity', terminalId, quietMs })
    )

    function send(frame: MainFrame): void {
      if (socket.readyState !== socket.OPEN) return
      // Validate AT SOURCE (main → phone), except the terminal bytes: those are built from typed
      // values on the hot path and never carry session content of their own.
      if (!frame.type.startsWith('terminal.')) {
        const r = MainFrameSchema.safeParse(frame)
        if (!r.success) {
          log(`${LOG} code=frame_invalid path=${issuePath(r.error)}`)
          return
        }
      }
      try {
        socket.send(JSON.stringify(frame))
      } catch {
        log(`${LOG} code=send_failed`)
      }
    }
    const sendError = (code: RemoteErrorCode, path?: string): void =>
      send({ type: 'error', code, ...(path !== undefined ? { path } : {}) })

    function stopPolling(): void {
      if (poll !== null) clearInterval(poll)
      poll = null
    }
    // A stalled sink on a pty that prints nothing more never notices its socket drained: poll the
    // manager until the socket is below the low mark (step 4 review). Started by a send that left
    // the socket over the high mark, stopped once it has drained, on detach and on close.
    function startPolling(terminalId: string): void {
      if (poll !== null) return
      poll = setInterval(() => {
        deps.terminals.pollSinks(terminalId)
        if (socket.bufferedAmount < REMOTE_LOW_MARK) stopPolling()
      }, pollMs)
    }

    function detachViewed(): void {
      stopPolling()
      if (viewing !== null) deps.terminals.detach(viewing, sinkId)
      viewing = null
    }

    function stopViewing(): void {
      activity?.stop()
      detachViewed()
    }

    function setViewer(terminalId: string | null, cols: number, rows: number): void {
      viewerOwner = self
      deps.hub.setRemoteViewer({ kind: 'remote', deviceId: device.id, terminalId, cols, rows })
    }

    function attachTerminal(terminalId: string, cols: number, rows: number): void {
      if (!deps.terminals.has(terminalId) || deps.hub.sessionIdForTerminal(terminalId) === null) {
        sendError('unknown_terminal')
        return
      }
      // The phone sends `view` again on every resize (the keyboard opens): the watch goes on then,
      // or the dots would lose their proof each time.
      if (terminalId !== viewing) activity?.start(terminalId)
      detachViewed()
      viewing = terminalId
      // The viewer first: the phone's size is the pty's from here (spec §4), so the snapshot the
      // sink gets is already drawn at the phone's size.
      setViewer(terminalId, cols, rows)
      const owner = deps.terminals.sizeOwnerOf(terminalId)
      if (owner !== null) {
        send({
          type: 'terminal.sizeOwner',
          terminalId,
          owner: owner.owner,
          cols: owner.cols,
          rows: owner.rows
        })
      }
      let snapshotSent = false
      const sink = createRemoteSink(
        sinkId,
        (message) => {
          if (message.type === 'exit') {
            send({ type: 'terminal.exit', terminalId, exitCode: message.exitCode })
            return
          }
          if (message.type === 'snapshot') snapshotSent = true
          send({
            type: message.type === 'snapshot' ? 'terminal.snapshot' : 'terminal.output',
            terminalId,
            data: message.data
          })
          if (socket.bufferedAmount > REMOTE_HIGH_MARK) startPolling(terminalId)
        },
        () => socket.bufferedAmount,
        () => stopPolling()
      )
      deps.terminals.attachSink(terminalId, sink)
      // The reply to `view` is always a `terminal.snapshot` (spec §7). A terminal that has printed
      // nothing has no screen, so its sink is live at once and the manager posts none: say so.
      if (sink.state === 'live' && !snapshotSent) {
        send({ type: 'terminal.snapshot', terminalId, data: '' })
      }
    }

    function onView(frame: Extract<PhoneFrame, { type: 'view' }>): void {
      if (frame.terminalId === null) {
        stopViewing()
        setViewer(null, frame.cols, frame.rows)
        return
      }
      attachTerminal(frame.terminalId, frame.cols, frame.rows)
    }

    function onInput(frame: Extract<PhoneFrame, { type: 'input' }>): void {
      if (frame.terminalId !== viewing) {
        sendError('not_viewing')
        return
      }
      if (!deps.terminals.input(frame.terminalId, frame.data, 'phone'))
        sendError('unknown_terminal')
    }

    /** The ONE owner of the phone's alert frame and its skip rule (CUJ 7): never for the terminal
     *  the phone is viewing NOW (read at send time), nor for a session with no terminal. */
    function sendAlert(sessionId: string, title: string, body: string): void {
      const terminalId = deps.hub.terminalIdFor(sessionId)
      if (terminalId === null || terminalId === viewing) return
      send({ type: 'alert', terminalId, sessionId, kind: 'needs-you', title, body })
    }

    function subscribe(): void {
      off.push(
        deps.hub.onBoardEvent(({ event }) => {
          let candidate: unknown
          if (event.type === 'session.updated') {
            const terminalId = deps.hub.terminalIdFor(event.id)
            if (terminalId === null) return
            candidate = { ...event, terminalId }
          } else if (event.type === 'session.removed') {
            candidate = event
          } else {
            return
          }
          const r = RemoteDeltaSchema.safeParse(candidate)
          if (!r.success) {
            const issue = r.error.issues[0]
            log(
              `${LOG} code=delta_dropped path=${issue?.path.join('.') ?? ''} issue=${issue?.code ?? ''}`
            )
            return
          }
          send({ type: 'state.delta', delta: r.data })
        }),
        deps.hub.onRaised((raised) =>
          sendAlert(raised.id, raised.sessionName, REMOTE_TERMS.alertBody(raised.pendingToolName))
        ),
        // A desktop reminder of a session still blocked: the same frame, the wait added to the body
        // (spec 2026-12-15-phone-reminders-design.md).
        deps.hub.onReminded((reminded) =>
          sendAlert(
            reminded.id,
            reminded.sessionName,
            REMOTE_TERMS.reminderBody(reminded.pendingToolName, reminded.waitedMs)
          )
        )
      )
      if (deps.offers !== undefined) off.push(deps.offers.onChange(sendOffers))
      if (deps.tags !== undefined) off.push(deps.tags.onChange(sendTags))
      if (deps.pastSessions !== undefined)
        off.push(deps.pastSessions.onChange(() => pastChanges.note(PAST_KEY)))
      off.push(
        deps.hub.onTranscriptGrow((sessionId) => {
          const terminalId = deps.hub.terminalIdFor(sessionId)
          if (terminalId !== null) chatChanges.note(terminalId)
        })
      )
    }

    // At most the frame's cap: a list over it would fail the frame's schema and the phone would
    // silently stop getting tags. The cut is logged by count only (a tag name is operator text).
    const sendTags = (): void => {
      if (deps.tags === undefined) return
      const all = tagsFrameOrder(deps.tags.list())
      if (all.length > TAGS_FRAME_MAX) log(`${LOG} code=tags_frame_capped count=${all.length}`)
      send({ type: 'tags', tags: all.slice(0, TAGS_FRAME_MAX) })
    }

    // At most the frame's cap, newest first: a list over it would fail the frame's schema and
    // the phone would silently stop getting offers.
    const sendOffers = (): void => {
      if (deps.offers === undefined) return
      const offers = [...deps.offers.list()]
        .sort((a, b) => b.offeredAt - a.offeredAt)
        .slice(0, OFFERS_FRAME_MAX)
      send({ type: 'files.offers', offers })
    }

    function onHello(frame: Extract<PhoneFrame, { type: 'hello' }>): void {
      deps.onHello?.()
      if (frame.protocolVersion !== PROTOCOL_VERSION) {
        log(
          `${LOG} code=version_mismatch phone=${frame.protocolVersion} desktop=${PROTOCOL_VERSION}`
        )
        // Both versions go to the phone: it alone says which app to update (the desktop shows
        // nothing, owner pick 2026-11-27).
        send({
          type: 'welcome',
          ok: false,
          code: 'version_mismatch',
          protocolVersion: PROTOCOL_VERSION,
          appVersion: deps.appVersion
        })
        socket.close(CLOSE_VERSION)
        return
      }
      send({
        type: 'welcome',
        ok: true,
        protocolVersion: PROTOCOL_VERSION,
        appVersion: deps.appVersion
      })
      // One device, one live socket: a half-dead older socket is retired now (it types and views
      // no more) instead of at its stale close.
      if (live !== me) {
        live?.retire()
        live = me
      }
      // Subscribe and snapshot in one tick: no delta falls between them. A repeated hello gets a
      // fresh snapshot and keeps its one set of subscriptions.
      if (!greeted) subscribe()
      greeted = true
      send({ type: 'state.snapshot', sessions: deps.hub.remoteSessions() })
      sendOffers()
      sendTags()
    }

    async function onRpc(frame: Extract<PhoneFrame, { type: 'rpc' }>): Promise<void> {
      const result = await runRpc(deps, log, frame)
      send({ type: 'rpc.result', id: frame.id, ...result })
    }

    function handle(frame: PhoneFrame): void {
      if (frame.type === 'hello') return onHello(frame)
      if (!greeted) return sendError('bad_frame', 'type')
      if (frame.type === 'view') return onView(frame)
      if (frame.type === 'input') return onInput(frame)
      void onRpc(frame)
    }

    /** Stop acting for this socket: no feeds, no sink, no input; the socket is closed. The viewer slot
     *  is given back only if this socket still owns it. */
    function retire(): void {
      if (retired) return
      retired = true
      teardown()
      socket.close(1000)
    }

    socket.on('message', (data, isBinary) => {
      if (retired) return
      // Nothing here may throw into the socket's emitter (an uncaught exception in main).
      try {
        const parsed = isBinary
          ? ({ ok: false, path: '(root)' } as const)
          : parseFrame(textOf(data))
        if (!parsed.ok) {
          log(`${LOG} code=bad_frame path=${parsed.path}`)
          sendError('bad_frame', parsed.path)
          return
        }
        handle(parsed.frame)
      } catch {
        log(`${LOG} code=frame_handler_threw`)
      }
    })

    function teardown(): void {
      for (const unsubscribe of off) unsubscribe()
      off = []
      pastChanges.dispose()
      chatChanges.dispose()
      stopViewing()
      // The desktop owns the size again (spec §4: including a stale close).
      if (viewerOwner === self) {
        viewerOwner = null
        deps.hub.setRemoteViewer(null)
      }
      if (live === me) live = null
    }

    socket.on('close', () => {
      retired = true
      teardown()
    })
  }
}
