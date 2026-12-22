// Hook-status feature — the localhost HTTP listener that receives Claude Code hook POSTs.
//
// Binds to 127.0.0.1 only (never 0.0.0.0). Every inbound POST is validated at a fail-closed
// boundary: HookEventSchema, ModReportSchema on `/mod/report`, ModPromptSchema on `/mod/prompt`, or
// an MCP route's JSON-RPC schema (`/mcp/goals`, `/mcp/memory`, `/mcp/files`), or a token route's
// own schema (`/mod/memory/*`). On bad input: respond 400 + log PATH + CODE only — NEVER log the
// body (payloads carry prompt/tool_input/last_assistant_message).
//
// Body-size cap (MAX_BODY_BYTES): any request exceeding the cap is rejected 400.
// A request carrying an `Origin` header (a browser) is rejected 403 before the body is read.
// 'error' handler on the server tolerates EADDRINUSE (log + skip).
// `/mod/report` carries the bridge mod's report (ModReportSchema), behind the same method, Origin
// and body-cap guards; `/mod/prompt` carries who sent each prompt (ModPromptSchema), behind the
// same guards. Each MCP route (`mcpRoutes`; the goals server at `/mcp/goals`, the memory server
// at `/mcp/memory`, the files server at `/mcp/files` when the app gives one) is an app MCP
// endpoint behind the same guards plus its own bearer token (401 before the body is read;
// `mcp/mcpEndpoint.ts` parses the JSON-RPC body). A path under `/mcp/` with no route is 404.
// Each token route (`tokenRoutes`; the memory mod's at `MOD_MEMORY_PATHS`,
// `memory/modMemoryRoutes.ts`) works the same way behind its own bearer and answers its handler's
// JSON, or 400 with the issue's PATH + CODE logged; a path under `/mod/memory/` with no route is
// 404. Every other path must be a hook channel path (`hookChannel.ts`, T-D13): `/h/<token>` with a
// live token, then `/` (a hook), `/mod/report` or `/mod/prompt`; anything else is 401
// (`code=channel_unauthorized`) before the body is read, a bare `/` included, and an unknown route
// after a live token is 404. When the body ends the token is resolved again (revoked meanwhile:
// 401), and a body that names a live session other than the token's own is 403
// (`code=channel_session_mismatch`) before any handler runs or a pending rename is taken. A log
// line names a path or code, never the token or the URL. Never throws past the request handler.
// [.claude/rules/zod-boundaries.md; spec hookServer.ts Code Map]

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { HookEventSchema, type HookEvent } from '../../shared/schemas/hookEvent'
import { ModReportSchema, type ModReport } from '../../shared/schemas/modReport'
import { ModPromptSchema, type ModPrompt } from '../../shared/schemas/modPrompt'
import {
  HOST,
  PORT,
  MAX_BODY_BYTES,
  MOD_REPORT_PATH,
  MOD_PROMPT_PATH,
  MCP_PATH_PREFIX,
  MOD_MEMORY_PATH_PREFIX
} from './hookContract'
import { buildHookResponseBody } from './hookResponse'
import { channelAllows, parseChannelPath, type HookGrant } from './hookChannel'
import type { BoundaryErrorRecord } from '../c9watch/reducer'
import type { JsonRpcResponse, McpRoute } from '../mcp/mcpEndpoint'
import { hasOriginHeader } from '../net/requestGuards'

/** A token route's answer: 200 with its JSON body, or 400 whose path and code the server logs as a
 *  boundary error, never with a value. */
export type TokenRouteAnswer =
  | { status: 200; body: Record<string, unknown> }
  | { status: 400; path: string; code: string }

/** A route behind its own bearer that answers JSON (the memory mod's, `memory/modMemoryRoutes.ts`). */
export interface TokenRoute {
  path: string
  /** The bearer's handler, or null on a miss. Opened before the body is read and again when it ended. */
  open(authorization: string | undefined): ((body: unknown) => TokenRouteAnswer) | null
  /** A `route=mod_memory code=<code>` line; the route adds its own prefix. */
  log(line: string): void
}

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const

/** Writes one response. */
type Respond = (res: ServerResponse) => void

/** An MCP route or a token route, as the request handler drives it: `area` names its log lines
 *  (`route=<area> code=unauthorized`, `code=<area>_handler_error`); a handler's result writes the
 *  response. The handler turns its answer into JSON before it returns, so an answer that cannot
 *  be serialised throws inside the request's `try` (500), never while the response is written.
 *  An MCP tool that answers later (the sessions server's send) gives a promise of the writer;
 *  its rejection is a 500 like a throw. */
interface BearerRoute {
  area: 'mcp' | 'mod_memory'
  open(authorization: string | undefined): ((body: unknown) => Respond | Promise<Respond>) | null
  log(line: string): void
}

/** The writer for one MCP response: 202 and no body for a notification. */
function mcpRespond(response: JsonRpcResponse | null): Respond {
  const json = response === null ? null : JSON.stringify(response)
  return (res) => {
    if (json === null) res.writeHead(202).end()
    else res.writeHead(200, JSON_HEADERS).end(json)
  }
}

/** Writes a bearer handler's answer: now, or once a tool that answers later settles; a rejection
 *  goes to `failed` (a 500, like a throw). */
function writeBearerAnswer(
  respond: Respond | Promise<Respond>,
  res: ServerResponse,
  failed: () => void
): void {
  if (respond instanceof Promise) respond.then((r) => r(res)).catch(failed)
  else respond(res)
}

function fromMcpRoute(route: McpRoute): BearerRoute {
  return {
    area: 'mcp',
    open(authorization) {
      const handle = route.open(authorization)
      if (handle === null) return null
      return (body) => {
        const response = handle(body)
        return response instanceof Promise ? response.then(mcpRespond) : mcpRespond(response)
      }
    },
    log: (line) => route.log(line)
  }
}

function fromTokenRoute(route: TokenRoute, log: (err: BoundaryErrorRecord) => void): BearerRoute {
  return {
    area: 'mod_memory',
    open(authorization) {
      const handle = route.open(authorization)
      if (handle === null) return null
      return (body) => {
        const answer = handle(body)
        if (answer.status === 200) {
          const json = JSON.stringify(answer.body)
          return (res) => res.writeHead(200, JSON_HEADERS).end(json)
        }
        return (res) => {
          log({ path: answer.path, code: answer.code })
          res.writeHead(400).end()
        }
      }
    },
    log: (line) => route.log(line)
  }
}

/** What the server asks the hook channel (`hookChannel.ts`): whose a token is, and whether a
 *  session is live (a card in any window). */
export interface HookChannelGate {
  resolve(token: string): HookGrant | null
  isLive(sessionId: string): boolean
}

export interface HookServerOptions {
  /** Called when a POST arrives with a valid, schema-parsed hook event. */
  onHookEvent: (evt: HookEvent) => void
  /** The hook channel: every hook, mod report and prompt origin arrives under a live token, for
   *  the token's own session or one no card holds (T-D13). Required: there is no open mode. */
  channel: HookChannelGate
  /** Boundary-error sink — receives PATH + CODE only, NEVER body content. */
  log?: (err: BoundaryErrorRecord) => void
  /** Override the bind port (default PORT). Tests pass 0 for an ephemeral port. */
  port?: number
  /** Override the bind host (default HOST). */
  host?: string
  /** Called once the server is listening, with the actually-bound port. */
  onListening?: (port: number) => void
  /** Called on a server-level error (a failed bind, `EADDRINUSE` included) with the errno CODE
   *  only. Main's server-health state reads it: SEC-6 withholds `--settings` and UX-05 shows a
   *  banner, so a port another process holds never fails silently. */
  onError?: (errno: string) => void
  /** Name-sync — read AND CLEAR this session's pending rename, or null when nothing is
   *  pending. Wired to `pendingTitles.take` in main. Optional: when absent the server keeps
   *  its historical always-empty-200 behaviour, so every existing test stays valid. */
  takePendingTitle?: (sessionId: string) => string | null
  /** The bridge mod's report (spec 2026-10-18 §2), schema-parsed; false when it was dropped (no
   *  live session has its id), answered 409 so the mod does not count it as sent and tries again
   *  after the next turn (a report can race a `/clear` adoption). Absent: `/mod/report` is parsed
   *  and answered 200, and nothing receives it. */
  onModReport?: (report: ModReport) => boolean
  /** Who sent a prompt (`prompt.submit`'s origin), schema-parsed; false when no live session has
   *  its id, answered 409 (the mod drops it: the next prompt sends its own). Absent: `/mod/prompt`
   *  is parsed and answered 200, and nothing receives it. */
  onModPrompt?: (prompt: ModPrompt) => boolean
  /** The app's MCP endpoints, one route per server (`mcp/mcpEndpoint.ts` `mcpRoute`; the goals
   *  server at `GOALS_MCP_PATH`, spec 2026-10-19 goals). A route's `log` gets a `code=` line only,
   *  never a header value. A path under `MCP_PATH_PREFIX` with no route is answered 404. */
  mcpRoutes?: readonly McpRoute[]
  /** The routes behind their own bearer that answer JSON (the memory mod's, `MOD_MEMORY_PATHS`). A
   *  route's `log` gets a `code=` line only. A path under `MOD_MEMORY_PATH_PREFIX` with no route is
   *  answered 404. */
  tokenRoutes?: readonly TokenRoute[]
}

export interface HookServer {
  /** Shut down the listener. */
  close(): void
}

/**
 * Create and start the localhost HTTP hook listener.
 *
 * Handles POST requests: each `mcpRoutes` path is an MCP endpoint and each `tokenRoutes` path a
 * JSON route behind its own bearer; every other request names its session's channel token first
 * (`/h/<token>`, the URL claude and the bridge mod are given): then `/` is a hook, `/mod/report`
 * the bridge mod's report, `/mod/prompt` its prompt origin. Any
 * non-POST method is rejected with 405 before the body is read. Per the spec, the
 * handler NEVER throws past the request callback.
 *
 * Returns `{ close() }` — call to shut down cleanly (e.g. on app quit).
 */
export function createHookServer(options: HookServerOptions): HookServer {
  const { onHookEvent, takePendingTitle, onModReport, onModPrompt, channel } = options
  const log =
    options.log ??
    ((err: BoundaryErrorRecord): void => {
      console.warn(`[c9watch][hooks] dropped hook path=${err.path} code=${err.code}`)
    })
  const bearerRoutes = new Map<string, BearerRoute>()
  for (const r of options.mcpRoutes ?? []) bearerRoutes.set(r.path, fromMcpRoute(r))
  for (const r of options.tokenRoutes ?? []) bearerRoutes.set(r.path, fromTokenRoute(r, log))

  const server = createServer((req: IncomingMessage, res: ServerResponse): void => {
    // Only POST is accepted (Claude Code always POSTs its hooks). Reject any other
    // method with 405 BEFORE reading the body — a stray GET/health-check never reaches
    // the parser, and a non-POST carrying a valid body cannot fire onHookEvent.
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }

    // SEC-2 — a browser stamps `Origin` on every cross-origin POST, `no-cors` included, so any
    // web page the operator opens could otherwise post here. Claude's own hook POST carries no
    // `Origin` (probe 2026-09-28, claude 2.1.284: axios, no Origin/Referer). Refuse before the
    // body is read; log the CODE only — never the origin, it names the page.
    if (hasOriginHeader(req.headers)) {
      log({ path: '(request)', code: 'origin_rejected' })
      res.writeHead(403).end()
      return
    }

    // An MCP or token route: a live bearer token of THAT route's server or nothing, decided before
    // the body is read. A miss says nothing more than 401; the log carries the code only, never the
    // header.
    const route = (req.url ?? '/').split('?')[0] ?? '/'
    const bearer = bearerRoutes.get(route)
    if (
      bearer === undefined &&
      (route.startsWith(MCP_PATH_PREFIX) || route.startsWith(MOD_MEMORY_PATH_PREFIX))
    ) {
      res.writeHead(404).end()
      return
    }
    if (bearer !== undefined && bearer.open(req.headers.authorization) === null) {
      bearer.log(`route=${bearer.area} code=unauthorized`)
      res.writeHead(401).end()
      return
    }

    // T-D13 — anything else speaks for one session: its channel token must be live, decided before
    // the body is read. A miss says nothing more than 401; the log never holds the token or URL.
    let channelToken: string | null = null
    let channelRoute = route
    if (bearer === undefined) {
      const parsedPath = parseChannelPath(route)
      if (parsedPath === null || channel.resolve(parsedPath.token) === null) {
        log({ path: '(channel)', code: 'channel_unauthorized' })
        res.writeHead(401).end()
        return
      }
      channelToken = parsedPath.token
      channelRoute = parsedPath.route
      if (
        channelRoute !== '/' &&
        channelRoute !== MOD_REPORT_PATH &&
        channelRoute !== MOD_PROMPT_PATH
      ) {
        res.writeHead(404).end()
        return
      }
    }

    // Collect the body with a size cap. We use a byte counter instead of Buffer
    // concatenation to detect oversized payloads early.
    const chunks: Buffer[] = []
    let totalBytes = 0
    let tooLarge = false

    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return
      totalBytes += chunk.length
      if (totalBytes > MAX_BODY_BYTES) {
        tooLarge = true
        log({ path: '(body)', code: 'body_too_large' })
        res.writeHead(400).end()
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      if (tooLarge) return // already responded

      // A channel request: its token resolved AGAIN now, before anything is parsed: a card removed
      // (revoked) while the body arrived must not act, and a `/clear` meanwhile means the grant
      // now names the new id. A bearer route resolves its own below.
      const grant = channelToken === null ? null : channel.resolve(channelToken)
      if (bearer === undefined && grant === null) {
        log({ path: '(channel)', code: 'channel_unauthorized' })
        res.writeHead(401).end()
        return
      }
      /** The token's session, or one no card holds; any other live session is 403, before any
       *  handler or pending rename. */
      const mayActFor = (claimedId: string): boolean => {
        if (grant !== null && channelAllows(grant.sessionId, claimedId, channel.isLive)) return true
        log({ path: '(channel)', code: 'channel_session_mismatch' })
        res.writeHead(403).end()
        return false
      }

      // 1) JSON parse — value-free: a SyntaxError message can embed a window of the
      // raw body. We swallow the error and log by CODE only (never the body).
      const raw = Buffer.concat(chunks).toString('utf8')
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        log({ path: '(body)', code: 'invalid_json' })
        res.writeHead(400).end()
        return
      }

      // An MCP or token route (authorized above): its own boundary (an MCP route's JSON-RPC, a
      // token route's schema). The token is resolved AGAIN now: a session removed (revoked) while
      // the body arrived must not act, and a `/clear` meanwhile means the grant now names the new
      // id. A throw costs this request only (never-crash).
      if (bearer !== undefined) {
        const live = bearer.open(req.headers.authorization)
        if (live === null) {
          bearer.log(`route=${bearer.area} code=unauthorized`)
          res.writeHead(401).end()
          return
        }
        const handlerFailed = (): void => {
          bearer.log(`route=${bearer.area} code=${bearer.area}_handler_error`)
          if (!res.headersSent) res.writeHead(500).end()
        }
        let respond: Respond | Promise<Respond>
        try {
          respond = live(parsed)
        } catch {
          handlerFailed()
          return
        }
        writeBearerAnswer(respond, res, handlerFailed)
        return
      }

      // The bridge mod's report: its own boundary, same PATH + CODE-only log, an empty 200.
      if (channelRoute === MOD_REPORT_PATH) {
        const report = ModReportSchema.safeParse(parsed)
        if (!report.success) {
          const issue = report.error.issues[0]
          log({ path: (issue?.path ?? []).join('.') || '(root)', code: issue?.code ?? 'invalid' })
          res.writeHead(400).end()
          return
        }
        if (!mayActFor(report.data.sessionId)) return
        let kept = true
        try {
          kept = onModReport?.(report.data) ?? true
        } catch {
          log({ path: '(mod_report)', code: 'mod_report_handler_error' })
        }
        res.writeHead(kept ? 200 : 409).end()
        return
      }

      // Who sent a prompt: its own boundary, same PATH + CODE-only log, an empty 200.
      if (channelRoute === MOD_PROMPT_PATH) {
        const prompt = ModPromptSchema.safeParse(parsed)
        if (!prompt.success) {
          const issue = prompt.error.issues[0]
          log({ path: (issue?.path ?? []).join('.') || '(root)', code: issue?.code ?? 'invalid' })
          res.writeHead(400).end()
          return
        }
        if (!mayActFor(prompt.data.sessionId)) return
        let kept = true
        try {
          kept = onModPrompt?.(prompt.data) ?? true
        } catch {
          log({ path: '(mod_prompt)', code: 'mod_prompt_handler_error' })
        }
        res.writeHead(kept ? 200 : 409).end()
        return
      }

      // 2) Zod boundary — fail-closed, PATH + CODE only, NEVER body content.
      const result = HookEventSchema.safeParse(parsed)
      if (!result.success) {
        const issue = result.error.issues[0]
        log({
          path: (issue?.path ?? []).join('.') || '(root)',
          code: issue?.code ?? 'invalid'
        })
        res.writeHead(400).end()
        return
      }
      if (!mayActFor(result.data.session_id)) return

      // Valid event: invoke the consumer. Any exception from onHookEvent must not
      // crash the server — catch and log by code only (never the event content).
      try {
        onHookEvent(result.data)
      } catch {
        log({ path: '(hook)', code: 'hook_handler_error' })
      }

      // Name-sync — the one place this server writes a RESPONSE BODY. Claude reads it as
      // hook output, which is how a rename reaches a session that is already running.
      // `takePendingTitle` is read-and-clear (push once, never per prompt — see
      // pendingTitles.ts). Absent seam, or nothing pending, keeps the historical empty 200.
      //
      // NEVER-CRASH: a throw here must not cost every other session its ingest, so the
      // fallback is the same empty 200 the server has always sent. Log by CODE only — the
      // body carries an operator-typed name.
      // The title getter is passed LAZILY: `take` is read-and-clear, so only the event that
      // can actually deliver a rename may consume one. Eager consumption would let a Stop
      // swallow a pending rename that then goes nowhere (see hookResponse.ts).
      let body: string | null = null
      try {
        body = buildHookResponseBody(
          result.data.hook_event_name,
          () => takePendingTitle?.(result.data.session_id) ?? null
        )
      } catch {
        log({ path: '(response)', code: 'hook_response_error' })
        body = null
      }

      if (body !== null) {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(body)
        return
      }
      res.writeHead(200).end()
    })

    req.on('error', () => {
      // Request-level I/O error — log by code only, never throws.
      log({ path: '(request)', code: 'request_error' })
    })
  })

  // 'error' handler tolerates EADDRINUSE (log + skip, never crash).
  // A second window hit or a stale listener is non-fatal.
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      log({ path: '(server)', code: 'eaddrinuse' })
      // Do NOT throw — the spec says tolerate EADDRINUSE (log + skip).
    } else {
      log({ path: '(server)', code: err.code ?? 'server_error' })
    }
    options.onError?.(err.code ?? 'server_error')
  })

  // Bind to 127.0.0.1 only (never 0.0.0.0). port/host are injectable (tests bind port 0
  // for an ephemeral port); production passes neither, so it binds PORT/HOST.
  const bindPort = options.port ?? PORT
  const bindHost = options.host ?? HOST
  server.listen(bindPort, bindHost, () => {
    const addr = server.address()
    const actualPort = typeof addr === 'object' && addr !== null ? addr.port : bindPort
    options.onListening?.(actualPort)
  })

  return {
    close(): void {
      server.close()
    }
  }
}
