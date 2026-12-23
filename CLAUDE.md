# CLAUDE.md

claude-watcher: KDE-first Electron app that watches local `claude` sessions and embeds live
terminals. v1 (Epics 0–5) done; Epic 6 replaced the `c9watch` CLI with a native session engine.

`IdeasBoard.md` tracks new work. Remove an item when done or discarded. Never implement an item
right away: validate it systematically (bmad / superpowers), then implement it the same way.

**Designing, speccing, planning or choosing without the owner?** Read `technical-taste.md` first:
how the owner decides, default answers, reversed decisions not to revive, when to stop. A spec
names the sections it applied on its `Taste:` line (hook-checked). Unattended runs decide by it
and tag their own picks `[AGENT]` in the spec.

## Never commit (`.gitignore`) — PUBLIC repo; records hold home paths, work email, internal names

- `docs/superpowers/` (specs/plans — write there, never `git add`; a skill step saying "commit the
  spec" stops at the write), `_bmad-output/`, `_bmad/`, `.claude/skills/` (one tracked file under
  `_bmad-output/planning-artifacts` stays), `.claude/settings.local.json`, `TASKS.md`, `docs/bootstrap-*`.
- Build/test output: `node_modules`, `dist`, `out`, `test-results/`, `*.tsbuildinfo`,
  `.eslintcache`, `*.log*`, `__pycache__`. Never `git add -f`.

## Commands

`npm run dev` (HMR) · `build` (typecheck + bundle) · `build:dir` (packaged) · `typecheck` · `lint` (incl. `lint:flows`) ·
`format` · `test` / `test:watch` (Vitest) · `test:e2e` (Playwright-Electron) · `test:coverage` then `crap` ·
`test:acceptance` (local) · `smoke` (after `build:dir`, or `smoke:packaged`) · `mutate` (changed code: `.claude/rules/testing.md`) · release: `.claude/rules/release.md`.
Single test — Vitest projects `unit` (jsdom), `shared-node`, `main-unit`, `zone-berlin` (node): `npx vitest run <file>` · `npx vitest run --project main-unit -t "desync"`.

**Four profiles, four port sets — never ask the operator to close anything** (window titles end `(dev)` / `(drive)` / `(e2e)`; `src/main/profile.ts`):

| Profile                                                | hook  | API   | userData                                            |
| ------------------------------------------------------ | ----- | ----- | --------------------------------------------------- |
| default (packaged, smoke)                              | 9279  | 9281  | `~/.config/claude-watcher`                          |
| dev (`npm run dev`, signal `ELECTRON_RENDERER_URL`)    | 19279 | 19281 | `~/.config/claude-watcher-dev`                      |
| drive (`CLAUDE_WATCHER_PROFILE=drive`, `tests/drive/`) | 29279 | 29281 | `~/.config/claude-watcher-drive`                    |
| e2e (`CLAUDE_WATCHER_PROFILE=e2e`, `tests/e2e/`)       | 39279 | 39281 | temp dir per launch (`CLAUDE_WATCHER_E2E_DATA_DIR`) |

- The phone remote server's port per profile: 9283 / 19283 / 29283 / 39283 (`REMOTE_PORTS`). Sensor: `profile.remote.test.ts`.

**Visual changes:** tests cannot see CSS. `npm run build`, then drive the built app
(`tests/drive/driveApp.mjs`) — recipe in `.claude/rules/run-app.md`.
**Gates:** `npm run gate:ci` = CI's `gate` job (typecheck, lint, `test:coverage`, `crap` vs main's pins, flow docs, build); `-- --all` adds security (Docker), mutation and mobile; the `pre-push` hook runs `--all` on the working tree. RPMS metrics: the gate also checks `docs/agent/metrics.json` (`metrics check`, blocks) and, with `--all` on the owner's PC, records the run for the flow dashboard (`tools/gate/metrics.sh`, skill `metrics`; targets: today's pins, red on growth). Never push to find out; only the owner uses `--no-verify`. CI-only: `dast`, Gradle. node-pty / preload / packaging also
need `build:dir` + `smoke` (proves node-pty survives packaging — load-bearing).

## Architecture

- `src/main/` — main process. **node-pty runs HERE only.** `c9watch/` (reducer → enrich → ship;
  historical name), `hooks/`, `pty/`, `kde/`, `lifecycle/`, `persistence/`, `api/`, `remote/` (phone server, no `electron`), `files/` (phone file transfer), `send/` (guarded send + phone Stop), `chat/` (phone Chat view: reads the transcript by session id only; `marked`'s lexer only in `chat/chatAdapter/`, ADR 0003/0004), `themes/`,
  `mods/` (mod installs + host, Context), `ipc/` (trusted wrapper + every `register*Ipc`), `window/`
  (`createWindow`). `index.ts` = lifecycle + wiring only.
- `src/main/hub/` — `SessionHub` + the session engine: main's session truth for the app's life,
  built once at app-ready before the window (none under SMOKE); the window attaches a `WindowPort`.
- `src/preload/` — typed `contextBridge` seam; renderer never gets `ipcRenderer`/Node.
- `src/renderer/` — React UI (sandboxed), view-state in Zustand (`stores/boardStore.ts`).
- `src/mod/` — mods claude loads via `--plugin-dir`: `watcher-bridge` (reports), `watcher-memory`.
- `src/shared/` — `ipc/contract.ts` (`CH` registry), `schemas/hookEvent.ts` (hook POST), `schemas/session.ts`. `mobile/` (Android phone app: Expo, own tsc/eslint/Vitest, root lint ignores it; `modules/remote-service/` owns the socket; imports this as `@shared`): read `.claude/rules/mobile-design.md` first.
- `src/__fixtures__/` — fake hook feed, launched-session fixtures (never shipped).

Flow (one-way): launch spawn (minted `--session-id` + a channel token) → `reducer.upsertLaunched`;
hook POSTs to `/h/<token>/` → channel check → Zod → `reducer.applyHookStatus`; mod `/h/<token>/mod/prompt` → `ModPromptSchema` → `reducer.promptOrigin`; reducer → validated deltas over `CH.watchEvents` → renderer store →
selectors → components. Renderer never invents/mutates session truth.

## Load-bearing constraints (precedence order; read the rule file before touching a layer)

1. **Fail-closed Zod boundaries** (`rules/zod-boundaries.md`): one boundary per input; log error
   PATH + CODE only, never the value. Beats never-crash.
2. **Never-crash past the boundary** — one bad session must not take down the board.
3. **Typed IPC** (`rules/ipc.md`): every channel is `CH.*`, never a literal (ESLint
   `local-ipc/no-literal-channels`). New channel = contract → schema → main handler → preload + test.
4. **xterm imperative** (`rules/terminal.md`): refs only, never `useState`/store; hide kept-alive
   frames with `visibility:hidden` on the whole frame.
   - One pty, many sinks: one node-pty per terminal, main owns spawn and stop; a window mount only
     attaches a reader, and the phone's `view` owns the pty size while it shows that terminal.
5. **State ownership** (`rules/state.md`): session truth = main; view-state = Zustand; derived =
   selectors. Inject `now()`.
   - The hub holds session truth: one `SessionHub` for the app's life, never one per window.
6. **UI shape** (`rules/design.md`): one `ManageDialog` shell for every config surface; banned:
   native `<select>`, bare text `<input>`, `<button className>`, hand-made popovers, bare
   error/success lines (→ `Callout`), raw spacing (→ `--gap-*`/`--inset-*` roles) (each has a
   guard test). Every action ends in visible feedback; async buttons use `useAsyncAction`/`busy`.
   **Same thing, same word:** reuse the app's existing word for a thing (`copy/terms.ts`, spec
   `## Copy` table; technical-taste §4).
7. **Maintainability** (`rules/maintainability.md`): nothing stale survives; `npm run find-name`.
8. **Tests** (`rules/testing.md`): lint + `eslint-suppressions.json` budget that only shrinks.

**Debugging?** Read `rules/troubleshooting.md` first (Step-0 questions before theorizing).

## Native session engine

Hooks own every status transition; identity is minted at launch (`--session-id`), never `pid`;
every exit is archived or deleted with a reason; min claude version is checked at launch. Read
`.claude/rules/session-engine.md` before touching hooks, pty, lifecycle, past sessions, `/clear`.

- **Naming:** NEW code uses `claude-watcher` (files, stores, `[claude-watcher][memory]` logs).
  Existing `c9watch` dirs/`CH.watch*`/`[c9watch]` logs/`c9watch-settings.json` are a PENDING rename
  (needs a migration) — don't rename in passing. `rg -w c9watch src/` must never show a CLI spawn.

## Goals (`src/main/goals/`) and Memory (`src/main/memory/`); rules: `.claude/rules/session-engine.md`

Goals: `claude-watcher-goals.json`; MCP on the HOOK listener `/mcp/goals` (SEC-6); tokens memory-only; every non-planner session gets the goals MCP, links and the card's live workspace decide each call, of the worker tools only `mark_task_done` is pre-allowed.
Memory: `claude-watcher-memory.db` (`node:sqlite`, only via `memory/memoryDb.ts`); items global or per
workspace; MCP `/mcp/memory` (own tokens); the agent never deletes or pins. Recall in a running
session: `watcher-memory` → `/mod/memory/*`. Saves (`memory/extract/`): headless `claude -p` from
main (never a hook or node-pty); a value needs its quote in the transcript; never closes a task.
Memory, transcript and prompt text and model output are sensitive. Auto memory: `claudeAutoMemory`. Files (`src/main/files/`): a third MCP `/mcp/files` (own tokens, `send_to_phone`), plus `<userData>/uploads` as an extra folder (in the hook settings file, so no trust prompt; `--add-dir` only without one), while the phone remote is on. Scripted send (`src/main/send/`): a fourth MCP `/mcp/sessions` (own tokens, `send_to_session`), only for a session launched with `Can send to sessions`.

## Workspaces

- `Session.workspaceId` is REQUIRED session truth, stamped at launch (`buildLaunchedSession`),
  changed only via `CH.sessionSetWorkspace`. Renderer filters, never writes.
- **Alerts global, cards scoped.** `notifier.notify` and `computeBadgeCount` (`kde/badge.ts`) stay
  unfiltered in main; per-workspace badge is a renderer selector. Only skips: the session being
  looked at (`kde/viewedSession.ts`, `CH.viewFocusedTerminal`, `shouldEmitRaise`), and
  `notificationsEnabled` off (popups only; sound = `soundEnabled`).
- **Notification click raises + opens the session** (UX-12/R29): `kde/notificationActivate.ts` →
  `CH.attentionActivate` → `lib/openFromNotification.ts` (switch workspace, then `activateCard`;
  modal open → select only, re-checked after the switch). A session event never raises the window.
  Notifier holds shown popups (cap 50, R21).
- `Template`/`Shortcut`: a template links a shortcut by `promptShortcutId` (resolved at each launch; the shortcut's `params` rules carry the values' limits; no version bump); `workspaceId` `.nullable().default(null)` (null = global); `favorite`
  `.default(false)`, set only by `CH.*SetFavorite`; `scripted` / `canSend` `z.literal(true)` optional (absent = off, ADR 0005). `TEMPLATES_FILE_VERSION = 1`,
  `SHORTCUTS_FILE_VERSION = 3` (v2→v3: `parseShortcutsFile`). **Unmigrated bump wipes the store.**
- `PastSession.workspaceId` required; cascade deletes records. Record naming a missing workspace is
  hidden but KEPT (`code=past_sessions_hidden_unknown_workspace`, UX-03).
  `PAST_SESSIONS_FILE_VERSION` stays 1; fields additive; `memory` has its own file (R50).
- **Shortcuts by alias:** `settings.expanderKey` (`Ctrl+Alt+X`) opens `ExpanderBox`;
  `<alias> <values…>` expands `$1..$9`/`$*`/`$$` (`shortcuts/expand.ts`), result is TYPED, never
  submitted. Quoting: `"…"`/`'…'`, `\` escapes, unclosed quote takes the rest (never an error).
- **Workspace switch unmounts nothing** (hidden terminals stay mounted, `active={false}`).
- **Every `window.*` bridge is declared twice**: `src/preload/index.d.ts` AND
  `src/renderer/src/env.d.ts` (test program doesn't see the preload augment). Update both.

## Programmatic API

Read `.claude/rules/api.md`. Core: second listener `127.0.0.1:9281`, off by default, bearer token
in userData; every action is one `defineCommand` in `api/commands/` (router + OpenAPI generated
from `apiCommands`); wire session is state-only `.strict()`; a create never takes the view and
never takes caller prose (only `sessions.send`, `POST /v1/sessions/{id}/messages`, does, into a `Scripted` card, ADR 0005); `/clear` ends an SSE stream with `session.rebound`. The phone's commands are their own list, `remoteCommands` (`remote/commands/`, same `defineCommand`), run over the `rpc` frame (`remote/remoteSession.ts`); phone commands never enter `apiCommands`; a launch folder is a `folders.recent` entry or a typed path main checks (T-P8); a launch lands in the workspace the phone shows, and with no template it starts a plain claude (T-P9); a template launch sends a `prompt` run/skip choice with the `promptVersion` the phone showed (changed prompt: 409 `prompt_changed`); `past.list` / `past.open` list and reopen past sessions by record id only (main resolves folder and workspace) and never change the desktop's view, and the HTTP API has the same two (`GET /v1/past-sessions`, `POST /v1/past-sessions/{id}/open`, one shared answer in `api/pastSessions.ts`, T-A7); `sessions.tag` / `past.tag` turn one tag on or off per call through `ApiContext.tagToggle` (no command reaches the tags store, T-P14). `chat.page` / `chat.item` read a live terminal's or a Past record's conversation by id only, and a `chat.changed { terminalId }` push (coalesced per terminal, fed by `hub.onTranscriptGrow`) tells the phone to pull again (T-P15, T-P16); the newest page also has `queued` (sent texts claude still holds), and a `chat.activity { terminalId, quietMs }` push says how long the viewed `Working` screen has shown nothing new (ADR 0007). `chat.send` / `chat.stop` send one line into any card, or one Esc into a Working one (ADR 0006, T-P17). Sensor: `tests/main/remoteMirrors.guard.test.ts`.

## Custom themes (`src/main/themes/`)

Theme = `theme.json` (`.strict()`) + CSS + assets, composed by main into one stylesheet; bundled
Liquid Glass and Paper are read-only; a bad theme fails closed to Default. A theme's optional
`glass` key turns on the WebGL board glass (`renderer/src/glass/`; CSS stays the fallback under
`data-glass-on`). Full rules: `.claude/rules/themes.md`.

## node-pty + packaging; single instance (`lifecycle/singleInstance.ts`, UX-04)

Native module: EXTERNALIZED in electron-vite main config, `@electron/rebuild`, `asarUnpack`-ed;
`npm run smoke` proves it. Lock per userData (profiles don't block each other): a second launch
quits (`code=already_running`), the first raises. SMOKE skips the lock.

## Storage health (`src/main/storageHealth.ts`, UX-06/07)

Stores report to one collector → `CH.storageHealth` (name + code only) → `StorageNotice`. **A
dialog Save/Delete the disk refuses is UNDONE and throws `store_write_failed`** (`commit()`; each
Manage dialog, and every new one, maps it to `STORE_WRITE_FAILED_COPY`). Other writes keep the
change and report `write_failed` (`persistOrReport()`; removal paths never throw). Also
`corrupt_reset`, `read_failed`. Workspace delete commits before its cascade.

## Security (never weaken; threat model, pins and scans: `rules/security.md`)

`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`. Every main IPC listener goes
through `ipc` (`createRendererIpc`, `ipc/trustedIpc.ts`): only the app's own renderer top frame is
answered; only `index.ts` may import `ipcMain` (guard). Exception: electron-store registers its own
`electron-store-get-data` listener (unreachable: the preload exposes no `sendSync`). Packaged fuses:
no RunAsNode / NODE_OPTIONS / `--inspect`, asar-only (`electron-builder.yml`). **Smoke channels
exist only under `C9_SMOKE=1`** (`smoke/smokeIpc.ts`, SEC-8): `CH.ptyStart`/`ptyInput`/`ptyResize`/
`smokeReport` go through `registerSmokeIpc`; `CH.smokeConfig` is always registered. **A session id is no credential** (on argv): hooks, `/mod/report`, `/mod/prompt` need its channel token in the path (`hooks/hookChannel.ts`; 401 without, 403 for another live session; T-D13). **Caller text reaches claude by one core only** (ADR 0005, `send/sendWiring.ts`): into a `Scripted` card (the paired phone's `chat.send`: any card, ADR 0006), Enter only on exactly the sent line, never logged or echoed (T-A8, T-A9, T-P17; sensor `send/*.invariant.test.ts`, `remote/commands/chatSend.noEcho.invariant.test.ts`).
- **The remote server (`remote/`) is the one non-loopback listener:** only the `tailscale0` address in 100.64.0.0/10, `Origin` header 403, the paired device's token (sha256 only, 0600 file; revoke closes with 4401). Its two file routes (`POST /v1/remote/files` upload, `GET /v1/remote/files/<offerId>` download) run the same `Origin` → 403, token → 401 first; `send_to_phone` never offers a file in userData outside `uploads/`. Sensor: `remoteBind.guard`, `layers.guard`; T-P1–T-P5, T-P10–T-P12, T-P17.
- **`CH.driveFakePhoneView` and `window.drive` exist only in the drive and e2e profiles** (`registerDriveIpc.ts`, guard `driveIpc.guard.test.ts`).

## No application menu (`appMenu/appMenu.ts`); focused-view keys (`lib/terminalFocus.ts`, R1/R27/R10)

Linux/Windows: no menu; macOS: app + Edit only. The default menu ate claude's keys (Ctrl+R, Ctrl+M,
F11, Alt). Never bring back `optimizer.watchWindowShortcuts`. DevTools in dev = F12 only.
Playwright key presses skip accelerators — can't prove a key reaches the pty. claude keeps every
key while its terminal has focus (Ctrl+W, Ctrl+N, Esc). App keydown skips keys from inside `.xterm`
(`isInsideTerminal`). **No key archives** (R27) — only the Archive button.
Focus lands IN the terminal on every switch (`takeFocus`), never from a hidden mount or out of an
open dialog. `Esc to return` shows only while focus is outside.

## Enforcement

- **Strict TS** (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`). Never drop a flag — fix the consumer.
- Hooks (`.claude/hooks/`): PostToolUse runs `tsc` + `eslint` on edited TS; Stop runs `npm test` (skipped when the tree is unchanged since its last green run). Both exit 2 on red.
- ESLint: `no-floating-promises`, `consistent-type-imports`, `no-literal-channels`,
  `switch-exhaustiveness-check`. `npm run lint` also runs stylelint (raw CSS values → tokens),
  knip (dead code, `knip.json`), jscpd (duplication ≤ 0.5%, `.jscpd.json`) and `lint:flows` (`docs/flows/`).
- Guard tests in `tests/main/`: layers, comment-only `catch` allow-list, per-file `as` budget
  (both lists only shrink). `.only` fails Vitest and Playwright.
- `code-reviewer`: a fresh reviewer re-runs the gate, fault-injects every guard (revert → a test red).

## Versions (don't bump in passing)

Electron **44** (ABI 149), zod 4, zustand 5, React 19, @xterm/xterm 6, node-pty 1.1, Vitest 4. Node: each workflow's
`node-version` (kept equal by guard `supply-chain-pins`); scanners: `security/tools.Dockerfile`.
Electron 44 notes: `npm install` doesn't download the binary (first run or `npx install-electron --no`); a new major needs a `node-abi` that knows it; main `clipboard` is async; Playwright
`firstWindow()` resolves before `loadFile` — wait for the page first.
