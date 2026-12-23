---
paths:
  - 'src/main/api/**'
  - 'src/shared/schemas/api.ts'
---

# Rule: the programmatic API (`src/main/api/`)

Second localhost listener (beside the :9279 hook ingest) so external systems (n8n, another claude,
a webhook) can create a card and watch it. OFF by default (`settings.apiEnabled`), binds
`127.0.0.1:apiPort` (9281; 9280 is the operator's `kubectl-radar`), bearer token on every `/v1/*`.

**A CONTROL surface, not a content one:** a caller can run a prompt the operator wrote and read
STATE — never prompts, assistant prose or tool input. Config (workspaces, templates incl. their
resolved prompt and a linked shortcut's text) is readable; session content never is. One exception
takes caller text IN, never out: `sessions.send`, into a `Scripted` card (ADR 0005).

- A second, separate remote server (`src/main/remote/`: Tailscale address only, device token) is
  allowed; HTTP `/v1` rules below are unchanged. Its commands are their own list, `remoteCommands`
  (`remote/commands/`), built with `defineCommand` (they include `past.list` / `past.open`, the phone's Past sessions: a record id
  in, main resolves the rest, the desktop's view never changes; and `sessions.tag` / `past.tag`, one
  tag on or off per call through `ApiContext.tagToggle`, never the tags store, T-P14; and `chat.send` /
  `chat.stop`, the phone's Chat Send and Stop through `ApiContext.phoneChat`, ADR 0006, T-P17);
  `apiCommands` never changes for the phone.
  Sensor: `src/main/remote/commands/index.test.ts`. Its two file routes (`POST /v1/remote/files`
  upload, `GET /v1/remote/files/<offerId>` download; `remote/remoteFiles.ts`) are plain HTTP on
  that server, behind the same `Origin` check and device token; they are not `/v1` API commands.

## Canonical command

```ts
// src/main/api/commands/sessionsGet.ts — one action, one file, one object.
export const sessionsGetCommand = defineCommand({
  id: 'sessions.get',
  method: 'GET',
  path: '/v1/sessions/{id}',
  summary: 'One session card by its stable id',
  params: SessionIdParamsSchema, // all four slots declared; EmptySchema = "checked, must be empty"
  query: EmptySchema,
  body: null,
  output: ApiSessionSchema, // validated at source before writing
  successStatus: 200,
  errorStatuses: [401, 404, 503],
  async handler(ctx, { params }) {
    const seam = ctx.seam()
    if (seam === null) return { ok: false, status: 503, code: 'no_window' }
    const session = seam.getSession(params.id)
    if (session === null) return { ok: false, status: 404, code: 'session_not_found' }
    return { ok: true, status: 200, body: session }
  }
})
```

## Rules

- **The registry IS the API.** Router (`apiServer.ts`) and `/openapi.json` (`openapi.ts`) are both
  generated from `apiCommands` in `commands/index.ts`.
- **A new action = exactly 3 things:** the command file (reuse/add `.strict()` schemas in
  `src/shared/schemas/api.ts`), one entry in `commands/index.ts` (order = doc order only), a
  `main-unit` test driving the REAL server via `testSupport.ts` (`port: 0`). Server, token, docs,
  lifecycle stay untouched. Need context? Add a NARROW field to `ApiContext` (e.g. store `get`,
  never `save` — the API is not a write path into config).
- **Validated once, fails closed:** `params`/`query`/`body` each `safeParse`d; first miss → 400
  `invalid_request` + issue PATH. Response validated against `output`; mismatch → 500, never a write.
- **Errors are `{ error: { code, path? } }` only.** Codes enum-locked (`API_ERROR_CODES`) — we mint
  them. No message slot (nowhere to echo input).
- **Read through `ApiSeam`** (the SessionHub's, `hub.apiSeam()`), fed from inside
  `handleDelta`'s board-ship gate — a session the board doesn't show never reaches a client. No
  window attached to the hub → 503 `no_window` for `sessions.list`, `.get` and `.events`. A create
  reads no board: it goes through `ctx.launcher()` (`hub.launchSeam()`), which needs no window.
- **A create spawns in main and never takes the view:** `hub.launchAndSpawn` registers the recipe,
  spawns the pty, synthesizes the card and pushes the binding, then pushes `CH.launchRequested`;
  renderer calls `boardStore.registerLaunchedTerminal` (registry only, NOT `openLaunchedTerminal`).
  The terminal mounts hidden and only attaches a reader (`CH.terminalOpen` case a);
  `viewMode`, `focusedTerminalId`, active workspace untouched. Card lands in the
  TEMPLATE's workspace (global template → active workspace). The Goals sheet's `Start session`
  (`goals:start-sessions`), `Plan with Claude` (`goals:plan`) and a proposal's `Accept`
  (`goals:decide-proposal`) launch through the same `hub.launchAndSpawn`, so they never take the
  view either.
- **Prompt is never the caller's:** a template's prompt is its own `initialPrompt` or, when it links a
  shortcut (`promptShortcutId`, resolved at EACH launch), that shortcut's `text` and `params`. One
  main plan, `planTemplatePrompt` (`api/templateLaunch.ts`), decides it for all three doors: HTTP
  create (always runs it), the phone's `sessions.launch` (body `prompt` run/skip plus the
  `promptVersion` it showed; a changed prompt is 409 `prompt_changed`) and the desktop's
  `CH.sessionLaunchFromTemplate` (run/skip; no version check). `$1..$n` come from `args`
  (`shared/prompt/templateArgs.ts`, `expand.ts`); each value is checked against `maxLength` and the
  anchored regex (`compileParamPattern`), or only the length for an Any text rule (`pattern: null`);
  a miss is 400 `arg_invalid` path `args.<i>`. The result must not start with `-`; it is passed as
  the positional `[prompt]`, last in `composeClaudeCommand`, after ` -- `. Skip launches the template
  without its prompt. Only the first spawn passes it: a Reopen runs no prompt (`mintSpawn`). Sensor:
  `src/main/api/templateLaunch.test.ts`, `src/main/api/templateLaunch.invariant.test.ts`,
  `src/main/pty/launchSession.invariant.test.ts`.
- **A linked shortcut's text is readable:** `GET /v1/templates` (and the phone's `templates.list`)
  send the RESOLVED `initialPrompt` and `params`, plus `promptBroken` (the link is missing or the
  shortcut no longer qualifies) and `promptVersion`. Same config the API already shows for templates.
  Sensor: `src/main/api/commands/templatesList.test.ts`.
- **Stores keep a link whole:** deleting a linked shortcut is `shortcut_in_use`; a template that
  links a missing or non-qualifying shortcut is `prompt_shortcut_invalid`. Both bare codes. Sensor:
  `src/main/persistence/shortcuts.test.ts`, `src/main/persistence/templates.test.ts`.
- **Create refusal order:** 404 `template_not_found` → the prompt plan (400 `arg_invalid` /
  `template_has_no_prompt` / `prompt_too_long`, 409 `template_prompt_broken`) → 409 `folder_missing`
  (UX-11) → 503 `claude_version` (no desktop box; refusal reused 30 s, `createClaudeVersionGate`,
  R25) → 503 `hooks_unavailable` (`ctx.hooksListening()`, SEC-6) → 400 `template_workspace_gone`. A create needs no window (main owns the pty); `no_window` only without a hub (SMOKE).
- **Wire session is STATE ONLY** (`apiSession.ts` → `.strict()` `ApiSessionSchema`): `id`,
  `sessionName`, `status`, `column`, `enteredColumnAt`, `workspaceId`, `tagIds`, `projectPath`,
  `pendingToolName`, and `scripted` (only when on). A new `Session` field DROPS the frame (`code=session_projection_failed`)
  rather than leaking.
- **Send** (`POST /v1/sessions/{id}/messages`, `sessions.send`, ADR 0005): body `{ text }`
  (`SendTextSchema`: one line, 1–500), 202 `{ sent: true }`. The only route that takes caller text,
  and only for a `Scripted` card. No pre-check of its own: it calls `ctx.sendToSession`, the ONE
  guarded send core (`src/main/send/`, shared with the `send_to_session` MCP tool and the phone's
  `chat.send`), and maps the
  code: 404 `session_not_found`, 403 `session_not_scripted` (the only 403), 409 for the rest
  (`session_not_live`, `input_not_ready`, `input_has_draft`, `input_recent`, `send_in_progress`,
  `send_not_confirmed` are retryable; `send_left_in_box` and `claude_untested`, which also means an
  unreadable claude version, are not). A bad body is 400 with the path. The text is never logged or
  echoed. No window needed; it never takes the view. Sensor:
  `src/main/api/commands/sessionsSend.test.ts`, `src/main/send/oneInstance.test.ts`,
  `src/main/send/sendDoors.invariant.test.ts`, `src/main/send/sendNoEcho.invariant.test.ts`.
- **Past sessions** (`GET /v1/past-sessions`, `POST /v1/past-sessions/{id}/open`, ids `past.list` /
  `past.open` like the phone's): one selection and one Open answer for both doors,
  `api/pastSessions.ts` (`selectPastSessions`, `openPastSessionForCaller`); each door keeps only its
  own field projection. The list PICKS 7 fields into `.strict()` `ApiPastSession` (`sessionName`,
  `projectPath`, never the transcript path or memory); an unknown `?workspaceId=` is 404. The open
  takes the path id only (empty strict body and query), main resolves folder, name, workspace and
  tags, runs no prompt and never takes the view; it answers 201 like a create (`sessionId` = the id).
  Refusal order: 503 `claude_version` → 503 `hooks_unavailable` → 404 `session_not_found` → 409
  `folder_missing` / `already_open` / `session_running_elsewhere` / `transcript_missing`. No
  `no_window` gate on either. Sensor: `src/main/api/pastSessions.invariant.test.ts`,
  `src/main/api/commands/pastSessions.test.ts`, `src/main/api/pastSessions.hub.test.ts`; threat T-A7.
- **Catalog reads** (`GET /v1/workspaces`, `GET /v1/templates`) read stores (no `no_window`), PICK
  fields into `.strict()` `ApiWorkspace` (no `defaultCwd`, adds `active`) / `ApiTemplate`.
  `?scope=` is strict (workspace → its own only; `global` → global only; unknown → 404
  `workspace_not_found`).

## Never log body, values or token

- One line per request: `[claude-watcher][api] method=<M> route=<command.id>` — pattern, never URL.
- Failures: `code=` + Zod `path=` only. Never a `ZodError`, thrown value, or errno message.
- A 401 says nothing else.

## Token

32 random bytes → 64 lowercase hex in `claude-watcher-api-token` (userData), 0600 via `chmodSync`
once per process (on first `current()` that finds an existing file; `current()` caches). Not
exactly 64 hex → replaced. Read through a getter per request (regenerate needs no restart).
Compared with `timingSafeEqual` over sha256 of both sides. First mint is fail-soft (in memory);
`regenerate()` THROWS `token_write_failed` and keeps the old token.

## SSE (`GET /v1/sessions/{id}/events`)

- Every refusal decided BEFORE `sink.start()` (no error slot after headers).
- Frame 1 = SNAPSHOT. `start()` → `onEvent` → `sink.onClose(off)` → snapshot, nothing awaited in
  between (keeps deltas behind the snapshot; avoids a leaked subscription).
- LAST frame = `session.removed {id}` or `session.rebound {id, newId}` (R8, `/clear`), then close.
  Never follow the new id; never send a rebind as removed. `adoptCard` emits rebound before the old
  removal. Both `.strict()`, hoisted (`ApiSessionRemoved`, `ApiSessionRebound`); invalid rebound →
  end with no frame (`code=rebound_frame_invalid`).
- No replay (`Last-Event-ID` ignored). Max 32 streams (`API_SSE_MAX_STREAMS`) → 503
  `too_many_streams`. `: ping` every 15 s. Throwing subscriber contained (`createApiEventHub`
  iterates a copy).

## `/docs` and `/openapi.json` are PUBLIC

Served before the bearer check. OpenAPI 3.1 via `z.toJSONSchema`; request schemas with
`{ io: 'input' }` (so `.default()` fields publish optional). `.trim()`/`.refine()` are lost →
add a description. Swagger UI from `swagger-ui-dist` (`createRequire(__filename)`), a 3-file NAME
allow-list (no path join, no traversal). **Never `persistAuthorization`** (SEC-4, `docs.test.ts`).
**Every response carries security headers** through `apiHeaders()` in `apiServer.ts`:
`nosniff`, `no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: no-store`
(a stream: `no-cache`) and a CSP that loads and frames nothing (`API_DEFAULT_CSP`). The `/docs`
page has its own (`DOCS_CSP` in `docs.ts`): its files plus its one inline boot script by sha256 (the
hash is computed from `BOOT_SCRIPT`, so editing it needs nothing else). Sensor:
`src/main/api/apiHeaders.test.ts` (every kind of response) and the DAST scan (T14).
`swagger-ui-dist` pinned EXACTLY (5.32.15); **keep `"scarfSettings": { "enabled": false }`** in
`package.json` (telemetry opt-out).

## Lifecycle

`createApiLifecycle` starts/stops from settings: first apply on `did-finish-load`, `stop()` on
`will-quit`. `apply()` is idempotent — never restart on an unrelated patch (drops SSE streams).
Bind errors are async (`onError`): log `code=listen_failed errno=`, drop the entry so the next apply
retries, report `port_in_use`/`failed` → Settings shows the port is taken (R11). (Hook server
instead tolerates EADDRINUSE.)

## Accepted risks (only because the token holder is the operator's own loopback automation)

- **ReDoS on operator `pattern`:** bounded by checking `maxLength ≤ 200` FIRST in `validateArgs`.
  Order count → length → control chars → regex is load-bearing.
- **Any text parameter:** a parameter the operator switched to Any text (`pattern: null`, with the
  warning shown) lets a caller or the phone write up to its max length of single-line prose into
  claude's prompt. The caller still never reaches a flag (leading-dash guard, ` -- `), and the
  operator chose it. Threat row T-A6. Main accepts a blank Any text value; the desktop and phone
  forms refuse one (messages only, main decides).
- **A send is a real prompt:** the token holder can run any prompt, or a slash command with an
  argument, in a `Scripted` card (ADR 0005). The operator turns the switch on per template. Threat
  row T-A8 (the MCP door: T-A9). Sensor: `src/main/send/sendDoors.invariant.test.ts`.
- **No rate limit:** each create is a real claude. First thing to add if the token leaves the box.
- **`overrides` map grows per create** (504s too): recipes are what Reopen re-spawns from; fix with
  a rate limit, not by clearing recipes.

## claude's folder-trust gate

On a folder claude has never seen, it waits on "Is this a project you trust?" — create still 201s,
card sits in `Connecting`, prompt never submitted. Templates used by automation must name a folder
already opened in claude once.

## Don't

- Don't accept caller prose (no free-text `prompt` field — that is RCE behind one token). The one
  owner-approved exception is `sessions.send` into a `Scripted` card (ADR 0005); add no other.
- Don't run a regex before the length check; don't anchor by hand (`compileParamPattern` compiles
  standalone first — `a)|(.*` escapes naive anchors).
- Don't add a third listener to this API (the MCP paths `/mcp/goals`, `/mcp/memory`, `/mcp/files` and `/mcp/sessions` and the memory mod's `/mod/memory/*` live on the :9279 hook listener, not here); don't bind `0.0.0.0` or make the host a setting; don't add CORS.
- Don't widen `ApiSession` with content; don't drop `.strict()` from `api.ts` schemas.
- Don't return an unvalidated 200; don't pass `writeError` a runtime value.
