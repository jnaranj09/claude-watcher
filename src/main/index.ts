import { app, shell, BrowserWindow, ipcMain, nativeTheme, Menu } from 'electron'
import { join } from 'path'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { accessSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { electronApp, is } from '@electron-toolkit/utils'
import type { IPty } from 'node-pty'
import icon from '../../resources/icon.png?asset'
// Story 0.2 — channels go through the typed contract, never string literals.
import { CH } from '../shared/ipc/contract'
import type { TerminalManager } from './pty/terminalManager'
// Version gate — the spawn depends on `--session-id`, `-n` and `--settings`; a claude that
// does not know one of them dies instantly instead of degrading. Fails OPEN on an unreadable
// version (see claudeVersion.ts for why that inversion is deliberate).
import { createClaudeVersionGate, createVersionReads } from './pty/claudeVersion'
// Story 2.4 — the app-global settings store (electron-store in MAIN, behind a DI seam) +
// its versioned-Zod payload schema. The store is constructed ONCE (settings are app-global)
// and registered on the typed CH.settingsGet/Set channels.
// The renderer reads/writes via window.settings.* — never electron-store directly (F4).
import { createSettingsStore, type SettingsStore } from './persistence/settings'
import { createElectronSettingsBlobStore } from './persistence/electronSettingsBlobStore'
import { DEFAULT_SETTINGS } from '../shared/schemas/settings'
import { createWorkspacesStore, type WorkspacesStore } from './persistence/workspaces'
import { cascadeWorkspaceDelete } from './persistence/workspaceCascade'
import { createElectronWorkspacesBlobStore } from './persistence/electronWorkspacesBlobStore'
import {
  createTemplatesStore,
  type TemplateRuleRef,
  type TemplatesStore
} from './persistence/templates'
import { createElectronTemplatesBlobStore } from './persistence/electronTemplatesBlobStore'
import { createShortcutsStore, type ShortcutsStore } from './persistence/shortcuts'
import { promptLinkLookups } from './persistence/promptLinkLookups'
import { createElectronShortcutsBlobStore } from './persistence/electronShortcutsBlobStore'
// Past sessions — the main-owned archive of ended app-launched sessions (its own file; a
// corrupt history can never reset settings/templates/workspaces).
import {
  createPastSessionsStore,
  type PastSessionsMemoryBlobStore,
  type PastSessionsStore
} from './persistence/pastSessions'
import { createAppLivePastSessions } from './persistence/appLivePastSessions'
import { pastTasksMarkDone } from './persistence/pastSessionRecord'
import {
  createElectronPastSessionsBlobStore,
  createElectronPastSessionsMemoryBlobStore
} from './persistence/electronPastSessionsBlobStore'
import {
  archiveTranscriptCheck,
  createTranscriptLookupFromFs,
  transcriptLookupDepsFromFs
} from './pty/claudeTranscript'
import { createTranscriptInfoReaderFromFs } from './pty/claudeTranscriptInfo'
import { createTagsStore, type TagsStore } from './persistence/tags'
import { createElectronTagsBlobStore } from './persistence/electronTagsBlobStore'
// Rules — the main-owned rule list (Phase 2): the store + its IPC handler bodies + its Electron
// blob store (mirrors tags/templates), the hub's engine, the launch-time rules, the pure
// evaluation snapshot type, and the delta-pipeline order the engine depends on (spec §2.2).
import { createRulesStore, type RulesStore, type RulesStoreOptions } from './persistence/rules'
import { createElectronRulesBlobStore } from './persistence/electronRulesBlobStore'
import { createGoalsStore, type GoalsStore } from './persistence/goals'
import type { GoalsView } from '../shared/schemas/goal'
import { createElectronGoalsBlobStore } from './persistence/electronGoalsBlobStore'
import { sendGoalsChanged } from './ipc/sendGoalsChanged'
import { sendMemoryChanged } from './ipc/sendMemoryChanged'
import { sendPastSessionsChanged } from './ipc/sendPastSessionsChanged'
import { wirePastSessionsChanged } from './ipc/wirePastSessionsChanged'
import { createExtractResultPush } from './ipc/extractResultPush'
import { MEMORY_DB_FILE } from './memory/memoryDb'
import { createMemoryActivity } from './memory/memoryActivity'
import { memoryNameLookups } from './memory/memoryNames'
import { openMemory, type OpenedMemory } from './memory/memoryStartup'
import { regroupMemoryTasks } from './memory/sessionGoalStart'
import type { MemoryStore } from './memory/memoryStore'
import {
  createMemoryMcp,
  liveCardWorkspace,
  liveSessionMeta,
  markSessionsDeletedInMemory,
  memorySpawnExtras,
  memoryStep
} from './memory/memoryLaunch'
import { createAppExtractor } from './memory/extract/appExtractor'
// The file transfer (spec 2026-11-27): the upload and offer stores, the files MCP server
// (`send_to_phone`), its launch part and the delete hook, and the terminal's Ctrl+click on a path.
import { createUploadStore } from './files/uploadStore'
import { createOfferStore } from './files/offerStore'
import { createFilesMcp } from './files/filesMcp'
import { filesSpawnExtras } from './files/filesLaunch'
import { createSendWiring, realSendTimers } from './send/sendWiring'
import { quitFirstStep } from './lifecycle/quitFirstStep'
import { createSessionsMcp } from './send/sessionsMcp'
import { sessionsSpawnLink } from './send/sessionsLaunch'
import { markSessionsDeletedInFiles } from './files/filesDeleted'
import type { OfferStore, UploadStore } from './files/types'
import { isRunnable } from './fs/runnable'
import { registerFilePathIpc } from './ipc/registerFilePathIpc'
import { isExistingFile, terminalFolder } from './links/filePaths'
import { memoryCascadeStep } from './memory/extract/extractWiring'
import { readTranscriptSlice, transcriptFsOnDisk } from './memory/extract/transcriptReader'
import { buildPtyEnv } from './pty/ptyEnv'
import { goalSpawnExtras } from './goals/goalLaunch'
import { sessionNameOf } from './goals/sessionNameOf'
import { createGoalTokens } from './goals/mcp/goalTokens'
import { createHookChannel } from './hooks/hookChannel'
import { createHookSettingsFiles, removeLegacyHookSettings } from './hooks/hookSettingsFile'
import { MCP_SERVER_NAME, createMcpConfigs } from './goals/mcp/mcpConfigFile'
import { createMcpTools } from './goals/mcp/mcpTools'
import { createMcpEndpoint } from './mcp/mcpEndpoint'
import { createProposals } from './goals/proposals'
import { createGoalsFileExporter, nodeGoalsFileFs, type GoalsFileExporter } from './goals/goalsFile'
import {
  FILES_MCP_URL,
  GOALS_MCP_URL,
  MEMORY_MCP_URL,
  SESSIONS_MCP_URL
} from './hooks/hookContract'
import type { TagRuleRef } from './persistence/tags'
import type { RulesSnapshot } from './rules/evaluateRules'
import type { LaunchService } from './pty/launchSession'
// Story 6.3 — FAST REMOVAL: the extracted stop/exit removal decision (unit-tested in
// launchRemoval.test.ts). Stop and PTY-exit resolve the exact spawn-time terminalId →
// sessionId binding, clear it, and route the bound session's removal through the owning
// window's reducer → the SAME handleDelta chokepoint (session.removed → card gone NOW,
// no SessionEnd hook / feed event needed). Past sessions: `archiveBoundSessions` is the same
// removal for the paths that fire NO onExit (quit, window close).
import { archiveBoundSessions } from './pty/launchRemoval'
import type { ShellCompanionRegistry } from './pty/shellCompanion'
import { createLaunchedSet, type LaunchedSet } from './pty/launchedSet'
import { createProcessSessionSourceFromFs } from './pty/claudeSessionFile'
import { createRunningElsewhereCheckFromFs } from './pty/runningElsewhere'
// Programmatic API — the localhost HTTP listener and everything behind it. Every decision in it
// lives in one of these modules and is unit-tested there; this file only WIRES them (nothing can
// import index.ts, so no logic may live here that a test would need to reach).
import { createApiServer, type ApiServer } from './api/apiServer'
import { createApiTokenStore, type ApiTokenStore } from './api/apiToken'
import { createApiLifecycle, type ApiLifecycle } from './api/apiLifecycle'
import { buildOpenApiDocument } from './api/openapi'
import { createDocsRoutes, resolveSwaggerDistDir } from './api/docs'
import { apiCommands } from './api/commands'
import { API_SPAWN_TIMEOUT_MS } from './api/apiContract'
// Custom themes — the folder scanner (T5) and the apply lifecycle (T11), wired below.
import { createThemeScanner, type ThemeScanner } from './themes/themeScanner'
import { BUNDLED_THEME_IDS, bundledThemesDir } from './themes/bundledThemes'
import { modSourceDir, nodeModFs } from './mods/modInstall'
import { installAppMods } from './mods/startMods'
import { createModDirs } from './mods/modDirs'
import { createMemoryModChoice } from './mods/memoryModSpawn'
import { createSessionSetup } from './mods/sessionSetup'
import { createContextHandlers, nodeContextFs } from './mods/contextHandlers'
import { pushSessionSetupChanged, registerContextIpc } from './ipc/registerContextIpc'
import {
  createFileHistory,
  FILE_HISTORY_DIR,
  nodeFileHistoryFs,
  type FileHistory
} from './mods/fileHistory'
import { createThemeLifecycle, type ThemeLifecycle } from './themes/themeLifecycle'
// Story 3.5 (SM-2) — the append-only JSONL telemetry store (DI-seam'd, never-crash) +
// the REAL fs-backed line store (Electron-touching; injected from here — keeps telemetry.ts
// Electron-free + unit-testable). The Zod arg schema for the telemetry:acknowledge IPC arg.
import { createTelemetryStore, type TelemetryStore } from './persistence/telemetry'
import { createFsTelemetryLineStore } from './persistence/fsTelemetryLineStore'
// Story 4.1 (FR-13) — centralized clean teardown (SM-3 = 0 orphans). Extracted for
// unit coverage (mirrors shipGate.ts precedent). Wired on `before-quit` so EVERY quit
// path (app.quit(), window-all-closed → app.quit(), tray Quit) tears down owned sessions.
// B-1/M-2: stop PTYs EXPLICITLY IN MAIN (terminalManager.destroyAll → port.close THEN
// pty.kill) — NEVER via an incidental renderer unmount. See App.tsx ~199-203 (M-2 latch
// WARNING) and App.launch.test.tsx (the B-1 guardrail that MUST stay green).
import { teardownAllSessions } from './lifecycle/teardownAllSessions'
import { createOperatorInput } from './pty/operatorInput'
// Story 4.2 (FR-14) — the Quit-guard: liveness compute + cancel-safe decision helper.
// The before-quit is REFACTORED from the 4-1 unconditional teardown into guard-then-teardown
// in ONE handler (FROZEN #1: cancel-must-not-kill). The liveness compute is the same
// launched-set ∩ reducer-map ∩ columnForStatus triple the badge uses (single source of truth).
import { computeLiveLaunchedSessions } from './lifecycle/computeLiveLaunchedSessions'
import { handleBeforeQuit, type QuitGuardState } from './lifecycle/quitGuard'
import { QuitGuardPayloadSchema } from '../shared/schemas/quitGuard'
import type { QuitGuardPayload } from '../shared/ipc/contract'
// External links — every clicked link (terminal, window.open, a navigation) goes through ONE gate
// that opens http(s) in the OS default browser and refuses everything else.
import { createExternalLinks } from './links/externalLinks'
import { applicationMenuTemplate, installDevToolsToggle } from './appMenu/appMenu'
import { createServerHealth } from './serverHealth'
import { ServerHealthSchema, type ServerHealth } from '../shared/schemas/serverHealth'
import { wireRemote, type RemoteWiring } from './remote/wireRemote'
import { recentFolders } from './remote/recentFolders'
import { remoteCommands } from './remote/commands'
import { createSessionService, type SessionServiceDeps } from './sessions/sessionService'
import type { ApiContext } from './api/registry'
import { buildTagToggle } from './tags/tagToggleContext'
import type { RemoteState } from '../shared/schemas/remote'
import { createStorageHealth } from './storageHealth'
import { StorageHealthSchema, type StorageHealth } from '../shared/schemas/storageHealth'
import { claimSingleInstance } from './lifecycle/singleInstance'
// Session-rebind — claude can change its own session id mid-run (a `/clear` keeps the pty and
// the terminal, but fires SessionEnd for the old id and posts every later hook under a new
// one). These two decisions keep the card through that switch. [hooks/sessionRebind.ts]
import { createOrphanRegistry } from './hooks/sessionRebind'
import { PROFILE, e2eDataDir } from './profile'
import { createRendererIpc, rendererSource } from './ipc/trustedIpc'
import { registerPtyIpc } from './ipc/registerPtyIpc'
import { registerTerminalIpc } from './ipc/registerTerminalIpc'
import { registerDriveIpc } from './ipc/registerDriveIpc'
import { createStoreIpc } from './ipc/registerStoreIpc'
import { createAppIpc } from './ipc/registerAppIpc'
import {
  isExistingDirectory,
  readClaudeVersionRaw,
  readClaudeVersionRawAsync,
  registerLaunchIpc,
  resolveClaudeOnDisk,
  type LaunchIpc
} from './ipc/registerLaunchIpc'
import { createChat, createChatActivity, CHAT_NO_SERVICE } from './chat/createChat'
import type { ChatService } from './chat/chatPage'
import { createSessionHub, hubReducers, type SessionHub } from './hub/sessionHub'
import { makeCreateWindow } from './window/createWindow'

// Smoke mode (Story 0.1 AC-3): when C9_SMOKE=1, the renderer runs a scripted
// type -> read-back -> resize -> TUI sequence and reports a JSON verdict, which
// we persist to C9_SMOKE_OUT (or stdout) and then exit. This makes the packaged
// exit gate machine-verifiable in a headless/autonomous run.
const SMOKE = process.env.C9_SMOKE === '1'

// The ONE place main decides where its renderer comes from: `createWindow` loads it, and every IPC
// listener (registered through `ipc`, never `ipcMain` directly) answers only a top frame loaded
// from it (`ipc/trustedIpc.ts`, technical-taste §5b-22).
const RENDERER_SOURCE = rendererSource(
  is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined,
  join(__dirname, '../renderer/index.html')
)
const ipc = createRendererIpc({
  ipcMain,
  source: RENDERER_SOURCE,
  log: (line) => console.warn(line)
})
const SMOKE_OUT = process.env.C9_SMOKE_OUT || ''

// The run profile (`./profile.ts`): `npm run dev` keeps its data in its OWN userData dir and
// binds its own ports, so it runs beside the installed app without sharing a byte of state. An
// e2e run takes its userData from `CLAUDE_WATCHER_E2E_DATA_DIR` (a fresh temp dir per launch) and
// REFUSES to start without it, rather than fall back to a dir that may be the operator's.
// userData must be moved BEFORE app-ready — every store below is built after it.
if (PROFILE.name === 'e2e') {
  const dir = e2eDataDir(process.env)
  if (dir === null) {
    console.error('[claude-watcher][profile] code=e2e_data_dir_missing')
    app.exit(1)
    // app.exit ends the process synchronously; nothing below runs on a refused start.
  } else app.setPath('userData', dir)
} else if (PROFILE.name !== 'default') {
  app.setPath('userData', join(app.getPath('appData'), PROFILE.userDataDirName))
}
if (PROFILE.name !== 'default') {
  console.log(`[claude-watcher][profile] name=${PROFILE.name} hookPort=${PROFILE.hookPort}`)
}
const PROFILE_SETTINGS_DEFAULTS = { ...DEFAULT_SETTINGS, apiPort: PROFILE.apiPort }

// One app per profile (UX-04, `lifecycle/singleInstance.ts`). Taken AFTER the profile moved
// userData, because the lock lives there. A second launch quits at once — before app-ready,
// before any store or listener exists — and the first instance raises its window instead.
const IS_PRIMARY_INSTANCE = claimSingleInstance({
  smoke: SMOKE,
  requestLock: () => app.requestSingleInstanceLock(),
  onSecondInstance: (handler) => {
    app.on('second-instance', handler)
  },
  raise: () => raiseMainWindow(),
  log: (line) => console.log(line)
})
if (!IS_PRIMARY_INSTANCE) app.exit(0)

// Server health (UX-05, SEC-6, R11) — whether the hook ingest and the API really bound. Every
// change is pushed to the window (banner + Settings), validated AT SOURCE.
const serverHealth = createServerHealth({
  hookPort: PROFILE.hookPort,
  onChange: (health) => pushServerHealth(health)
})

function pushServerHealth(health: ServerHealth): void {
  const r = ServerHealthSchema.safeParse(health)
  if (!r.success) {
    const issue = r.error.issues[0]
    console.error(
      `[claude-watcher][health] dropped server-health path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
    )
    return
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) win.webContents.send(CH.serverHealth, r.data)
  }
}

// The phone remote's state (spec 2026-11-25 §5) — pushed to the window on every health or device
// change. `wireRemote` validates AT SOURCE before it calls this; the push re-checks nothing more.
function pushRemoteState(state: RemoteState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) win.webContents.send(CH.remoteState, state)
  }
}

// Storage health (UX-06, UX-07) — store files that could not be read or written this run. Every
// store reports into it; every new problem is pushed to the window (the notice), validated AT
// SOURCE. Store name + code only, never a path.
const storageHealth = createStorageHealth({
  onChange: (health) => pushStorageHealth(health)
})

function pushStorageHealth(health: StorageHealth): void {
  const r = StorageHealthSchema.safeParse(health)
  if (!r.success) {
    const issue = r.error.issues[0]
    console.error(
      `[claude-watcher][health] dropped storage-health path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
    )
    return
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) win.webContents.send(CH.storageHealth, r.data)
  }
}

// Restore + show + focus the one window. Operator-initiated ONLY (a second launch of the app);
// never call it from a session event — the no-self-raise rule (Epic-4 DECISION #2) stands.
function raiseMainWindow(): void {
  const win = BrowserWindow.getAllWindows()[0]
  if (win === undefined || win.isDestroyed()) return
  try {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  } catch {
    console.warn('[claude-watcher][instance] code=raise_failed')
  }
}

// --- Story 0.1 spike: single dedicated PTY forwarder ---------------------------
// THIS STORY ONLY: a single PTY streamed to the renderer over a minimal IPC
// channel. The full MessagePort + flow-control + DI-seam transport is Epic-3 /
// Story 0.2 work and is intentionally NOT built here.
//
// Channels:
//   renderer -> main : 'pty:start'  ()               request the PTY
//   renderer -> main : 'pty:input'  (string)         keystrokes
//   renderer -> main : 'pty:resize' ({cols, rows})   resize
//   main -> renderer : 'pty:data'   (string)         pty output bytes
//   main -> renderer : 'pty:exit'   ({exitCode})     pty exited
const SHELL = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash')

// Per-window PTY registry. IPC handlers are registered ONCE at module scope (see
// registerPtyIpc) and dispatch by `event.sender` so a second window from
// `app.on('activate')` neither throws (duplicate ipcMain.handle) nor accumulates
// stacked ipcMain.on listeners (Review F1). [Story 0.1 single-PTY spike]
const ptys = new Map<Electron.WebContents, IPty>()

// Story 3.1 (FR-10) — the ONE terminal manager. Embedded terminals are app-global like the
// settings store and the session hub (NOT window-scoped): the manager keys terminals by an opaque
// terminalId and dispatches per-terminal, so it does not need per-window instances. It is
// INDEPENDENT of both the PTY spike registry (`ptys`) and the session hub (`hub`) — a session
// delta must NEVER touch the PTY ports
// (the engine and terminal transports are separate). Constructed in registerTerminalIpc
// (after app-ready).
let terminalManager: TerminalManager | null = null

// Guarded send and the phone's Stop — when the operator last typed into each terminal (memory only, app-global like
// the manager whose input path feeds it).
const operatorInput = createOperatorInput(() => Date.now())

// Card shell pane — the plain-shell companions of launched terminals (shellCompanion.ts). Built in
// registerLaunchIpc (it needs the launch service); read at call time by the terminal:open/stop
// handlers registered earlier, so it is nullable there.
let shellCompanions: ShellCompanionRegistry | null = null

// Story 3.2 (FR-11) — the in-app LAUNCH flow. The launch SERVICE spawns raw `claude` under the
// REUSED terminal manager (file/cwd override) and fills the per-run LAUNCHED-SET at each mint
// (`mintSpawn`). Both are app-global (like the
// terminal manager + settings store — keyed by the stable session id / opaque terminalId, NOT
// per-window). Constructed after app-ready (so the terminal manager exists). The launched-set is
// born here; Story 3.3 CONSUMES it as the board+attention filter — 3.2 does NOT yet filter on it
// (the board still shows all sessions). [Source: story 3.2 Tasks 2/3/4; F5]
const launchedSet: LaunchedSet = createLaunchedSet()
let launchService: LaunchService | null = null

// Session-rebind — live launched ptys whose bound session id went quiet (claude changed its own
// id mid-run). APP-GLOBAL, keyed by terminalId, exactly like the terminal manager + launch
// service it reasons about (a terminal is window-independent). Per-run only, never persisted.
const orphanRegistry = createOrphanRegistry({
  // A live, cwd-matching orphan refused by the window ALONE is the one refusal that leaves a
  // healthy terminal with a frozen card (the exact proof below normally prevents it). CODE only.
  onWindowRefusal: () =>
    console.warn('[c9watch][hooks] path=(hook) code=hook_rebind_window_expired')
})
// Session-rebind PART 2b — claude's own per-process records (`~/.claude/sessions/<pid>.json`),
// the exact "this pty now runs id B" proof. Read only when an unknown id posts a status hook.
const processSessions = createProcessSessionSourceFromFs()
// UX-14 — Open/Resume refuse an id a live claude outside the app already runs (fails open).
const runningElsewhere = createRunningElsewhereCheckFromFs()

// The session hub (spec 2026-11-25 §1, hub/sessionHub.ts): the reducer, rules, tracker, notifier,
// reminders, tray, hook server, API event hub and viewers, built ONCE at app-ready before the
// window and kept until quit. Every IPC handler, the API listener and the quit guard read session
// truth through it. Null until app-ready, and for good under SMOKE (no session engine there: its
// hook listener would bind the port the packaged app holds).
let hub: SessionHub | null = null
/** The phone Chat view's service (`chat/createChat.ts`), built with the hub; null under SMOKE. */
let chatService: ChatService | null = null

// What `registerLaunchIpc` returns, kept for the Past session Open of the phone and the local API
// (`past.open`), which reuses the desktop's Open seams. Null until app-ready, and for good under SMOKE.
let launchIpc: LaunchIpc | null = null

// Programmatic API — the bearer token store (its own 0600 file in userData) and the listener's
// lifecycle. Both built after app-ready; null until then. The lifecycle is the ONLY thing that
// starts or stops the listener — settings drive it (`apply`), quit ends it (`stop`).
let apiTokenStore: ApiTokenStore | null = null
let apiLifecycle: ApiLifecycle | null = null
/** The phone remote (remote/wireRemote.ts): null until app-ready. */
let remote: RemoteWiring | null = null

// Custom themes — the folder scanner and the apply lifecycle, built after app-ready (userData).
let themeScanner: ThemeScanner | null = null

/** Liquid Glass and Paper ship READ-ONLY inside the app and win an id clash (spec 2026-09-25):
 *  <resourcesPath>/themes packaged, the repo's docs/themes/examples otherwise. One place, so the
 *  app's scanner and the smoke's probe read the same root. */
function bundledThemes(): { dir: string; ids: typeof BUNDLED_THEME_IDS } {
  return {
    dir: bundledThemesDir({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      mainDir: __dirname
    }),
    ids: BUNDLED_THEME_IDS
  }
}
let themeLifecycle: ThemeLifecycle | null = null

/** The ONE log sink every API piece writes to — the context, the server, the docs routes, the
 *  token store and the lifecycle. Each of those formats its own `[claude-watcher][api] code=…`
 *  line and never passes a value, so there is nothing to redact here. */
function apiLog(message: string): void {
  console.warn(message)
}

// Story 4.2 (FR-14) — mutable quit-guard state (owned at app scope; one app, one guard).
// Initialized here so the before-quit handler, quitConfirm, and quitCancel all share ONE state.
// isQuitting flips true ONLY when a real quit proceeds (guard passed / nothing-live).
// pendingGuard is true while the operator is viewing the Quit-guard modal.
const quitGuardState: QuitGuardState = { isQuitting: false, pendingGuard: false }

// Story 4.1 (FR-13) — stop every terminal on the window's `closed` (explicit-MAIN teardown). A
// terminal belongs to the app, not to a window (spec 2026-11-25 §2), and `closed` happens only on
// quit (a title-bar close minimizes), so this stops them all, the same way `teardownAllSessions`
// does on `before-quit` (which normally ran first: this is then a safe no-op). One teardown
// contract: always explicit in MAIN, never incidental via a renderer unmount (B-1/M-2 hard
// constraint).
//
// Past sessions (D-3) — the live sessions are ARCHIVED first: `stop()` fires no onExit, so nothing
// else would. That needs the hub's board, which `hub.dispose()` stops — so the `closed` handler
// runs THIS before the hub lets go.
function teardownWindowTerminals(): void {
  archiveLiveSessions()
  // B-1/M-2: explicit stop in MAIN — every port.close() THEN pty.kill() (FROZEN #1/#2;
  // architecture.md:554). NEVER rely on a renderer FocusedSession/EmbeddedTerminal unmount to kill
  // the PTY (that is the exact B-1 path; App.tsx ~199-203 WARNING).
  terminalManager?.destroyAll()
  // Card shell pane — drop the companion entries (their own ptys went with destroyAll).
  hub?.clearTerminals()
}

/** Past sessions (D-3) — archive every live launched session, for the paths that end sessions
 *  WITHOUT an onExit (quit: `teardownAllSessions`; window close: `teardownWindowTerminals`). Each
 *  one leaves through the hub's `removeLaunched(…, 'archive')`, the SAME chokepoint as a pty exit.
 *  The decision is `archiveBoundSessions` (launchRemoval.ts, unit-tested): idempotent, and it never
 *  throws (a failure logs a code; the quit goes on). */
function archiveLiveSessions(): void {
  archiveBoundSessions(
    launchService,
    (_terminalId, sessionId) => hub?.removeLaunched(sessionId, 'archive'),
    (message) => console.warn(message)
  )
}

// Story 2.4 — the ONE app-global settings store. Settings are app-global (NOT window-scoped),
// so this is a single instance for the whole app, constructed AFTER
// app-ready (electron-store needs userData). A null until then; registerSettingsIpc reads it.
let settingsStore: SettingsStore | null = null

// Workspaces — same lifecycle as settingsStore (needs app-ready for electron-store). Built
// BEFORE templatesStore (see the construction block below): the launch path reads the
// workspaces store.
let workspacesStore: WorkspacesStore | null = null
function requireWorkspacesStore(): WorkspacesStore {
  if (workspacesStore === null) throw new Error('workspaces_store_not_initialized')
  return workspacesStore
}

/** Workspaces — the live-session guard (spec W-6). A workspace with ANY card cannot be deleted.
 *  Reads the hub's reducer snapshot; keyed on the stable session id. */
function hasLiveSessions(workspaceId: string): boolean {
  return hub?.hasSessionsInWorkspace(workspaceId) ?? false
}

/** Past sessions — a live card blocks a second Open of the same id. */
function isSessionLive(sessionId: string): boolean {
  return hub?.hasSession(sessionId) ?? false
}

/** Workspaces — the scoped-config cascade (persistence/workspaceCascade.ts). Runs ONLY after a
 *  delete was allowed and committed. Late-bound on purpose: the workspaces store is constructed
 *  before templates, shortcuts, tags and rules exist. */
function cascade(workspaceId: string): void {
  cascadeWorkspaceDelete(workspaceId, {
    templates: templatesStore,
    shortcuts: shortcutsStore,
    tags: tagsStore,
    rules: rulesStore,
    goals: goalsStore,
    // The extractor forgets the workspace's saves (cancelling a running one) BEFORE the rows go.
    memory: memoryCascadeStep(
      () => extractor,
      () => memory
    ),
    pastSessions: pastSessionsStore,
    // A deleted workspace had no live cards (W-6), so this cancels nothing today; it keeps the
    // timers honest if that guard ever loosens.
    onRulesRemoved: () => hub?.rules.onRulesRemoved()
  })
}

// Session templates — same lifecycle as settingsStore (needs app-ready for electron-store).
let templatesStore: TemplatesStore | null = null
function requireTemplatesStore(): TemplatesStore {
  if (templatesStore === null) throw new Error('templates store not initialized')
  return templatesStore
}

// Past sessions — same lifecycle as templatesStore (needs app-ready for electron-store).
let pastSessionsStore: PastSessionsStore | null = null
// UX-01 — every card on the board also has a `live` record in the history file, so a crash
// still leaves it in Past sessions. App-global like the store (records are keyed by session id).
// The `tasksMarkDone` and `canSend` flags it carries: persistence/appLivePastSessions.ts.
const livePastSessions = createAppLivePastSessions({
  store: () => pastSessionsStore,
  now: () => Date.now(),
  goalTokens: () => goalMcp.tokens,
  launchService: () => launchService
})
/** Does claude still have a session's conversation? UX-08 (Open refuses) and NEW-5 (an archive
 *  writes no record) — the archive side only trusts a no-path scan while the hooks are bound. */
const hasTranscript = createTranscriptLookupFromFs()
const readTranscriptInfo = createTranscriptInfoReaderFromFs()
const archiveHasTranscript = archiveTranscriptCheck(hasTranscript, () =>
  serverHealth.hookListening()
)

function requirePastSessionsStore(): PastSessionsStore {
  if (pastSessionsStore === null) throw new Error('past_sessions_store_not_initialized')
  return pastSessionsStore
}

// Phrase shortcuts — same lifecycle as templatesStore (needs app-ready for electron-store).
let shortcutsStore: ShortcutsStore | null = null
function requireShortcutsStore(): ShortcutsStore {
  if (shortcutsStore === null) throw new Error('shortcuts store not initialized')
  return shortcutsStore
}

// Tags — same lifecycle as templatesStore (needs app-ready for electron-store).
let tagsStore: TagsStore | null = null
function requireTagsStore(): TagsStore {
  if (tagsStore === null) throw new Error('tags store not initialized')
  return tagsStore
}

// Rules — same lifecycle as the tags store (needs app-ready for electron-store).
let rulesStore: RulesStore | null = null
function requireRulesStore(): RulesStore {
  if (rulesStore === null) throw new Error('rules store not initialized')
  return rulesStore
}

// Goals — same lifecycle as the rules store (needs app-ready for electron-store). The GOALS.md
// exporter (goals/goalsFile.ts) runs inside the store's emit; none under SMOKE (no project writes).
let goalsStore: GoalsStore | null = null
let goalsFile: GoalsFileExporter | null = null
function requireGoalsStore(): GoalsStore {
  if (goalsStore === null) throw new Error('goals store not initialized')
  return goalsStore
}

// Memory (spec 2026-11-11) — one SQLite file in userData, opened after app-ready
// (memory/memoryStartup.ts). Null while memory is off: the file could not be opened, SMOKE, or the
// quit closed it. The activity record (what memory did per session) is memory only. A memory
// filter names tags and goals; the lookups read the stores live.
let memory: OpenedMemory | null = null
const memoryActivity = createMemoryActivity((line) => console.warn(line))
const memoryNames = memoryNameLookups({
  tags: () => tagsStore?.list() ?? [],
  goals: () => goalsStore?.view().goals ?? []
})
/** Memory on: the setting, read live (off takes effect for the next launch and for every tool call). */
const memoryEnabled = (): boolean => (settingsStore?.get() ?? DEFAULT_SETTINGS).memoryEnabled
const memoryStore = (): MemoryStore | null => memory?.store ?? null
/** The live card's stamp, as the memory tools and the extractor read it. */
const sessionMeta = liveSessionMeta({
  boards: () => (hub === null ? [] : [hub]),
  tasksForSession: (id) => goalsStore?.tasksForSession(id) ?? []
})
// The memory server (`/mcp/memory` on the hook listener, memory/memoryLaunch.ts): its tokens are its
// own, its config files share the goals server's folder (the goals instance's one start sweep
// clears both), and its tools read the store, the goals store (`task_report`) and the commands
// through their getters on every call.
const memoryMcp = createMemoryMcp({
  dir: () => app.getPath('userData'),
  report: storageHealth.reporterFor('memory'),
  enabled: memoryEnabled,
  store: memoryStore,
  session: sessionMeta,
  names: memoryNames,
  tasks: () => goalsStore,
  commands: () => memory?.commands ?? null,
  activity: memoryActivity,
  now: () => Date.now(),
  log: (line) => console.warn(line)
})
// The file transfer's stores (spec 2026-11-27), built in the ready block before the past-sessions
// store (its delete hooks reach the uploads) and the hub. Null under SMOKE (smoke shares userData;
// the upload store sweeps it) and before app-ready.
let uploadStore: UploadStore | null = null
let offerStore: OfferStore | null = null
// The files server (`/mcp/files` on the hook listener, files/filesMcp.ts): its tokens are its own,
// its config files share the goals server's folder, and every lookup is read when the tool runs.
const filesMcp = createFilesMcp({
  dir: () => app.getPath('userData'),
  report: storageHealth.reporterFor('remote'),
  offers: () => offerStore,
  folderOf: (id) => hub?.getSession(id)?.projectPath ?? null,
  terminalIdFor: (id) => hub?.terminalIdFor(id) ?? null,
  phonePaired: () => remote?.paired() ?? false,
  log: (line) => console.warn(line)
})
// One run's `claude --version` reads (R37): the launch gate reads through it; a memory save reuses
// its answer instead of a second blocking login-shell probe on main; the guarded send's refresh
// reads through the non-blocking probe.
const claudeVersionReads = createVersionReads(
  () => readClaudeVersionRaw(SHELL),
  () => readClaudeVersionRawAsync(SHELL)
)
// The ONE guarded send core (R25) and the phone's Stop (send/sendWiring.ts): the API and MCP reach
// it by session id, the phone by terminal id. Every door shares it; every lookup is a getter read at
// the send.
const sendWiring = createSendWiring({
  hub: () => hub,
  terminals: () => terminalManager,
  operatorInput,
  version: claudeVersionReads,
  timers: realSendTimers(),
  log: (line) => console.warn(line)
})
// The sessions server (`/mcp/sessions` on the hook listener, send/sessionsMcp.ts): its tokens are
// its own, minted only for a `Can send to sessions` launch; its config files share the goals
// server's folder (a refused write reports on the templates store, where the switch lives).
const sessionsMcp = createSessionsMcp({
  dir: () => app.getPath('userData'),
  report: storageHealth.reporterFor('templates'),
  sendToSession: sendWiring.sendToSession,
  log: (line) => console.warn(line)
})
// Saving memory from sessions (memory phase 2, memory/extract/appExtractor.ts): one queue for the
// app. Every input is a getter or Node's own function, so it is safe before memory opens and after
// the quit closes it (and under SMOKE, where memory never opens). The hook, removal and `/clear`
// save points are the watch feed's (window/memorySavePoints.ts); the start's catch-up is in the
// ready block; the quit's kill is teardownAllSessions' first step.
// What each save did reaches every ready window (validated at source; counts and a name only). The
// start's catch-up runs before the window exists, so a result waits in the hold until a window's
// renderer has loaded (createWindow's `rendererLoaded`, ruling R38).
const extractResults = createExtractResultPush((line) => console.warn(line))
const { extractor, start: startMemoryCatchUp } = createAppExtractor({
  settings: () => settingsStore?.get() ?? DEFAULT_SETTINGS,
  memory: () => memory,
  goals: () => goalsStore,
  pastSessions: () => pastSessionsStore,
  sessionMeta,
  activity: memoryActivity,
  push: (result) => extractResults.push(result),
  lookup: () => transcriptLookupDepsFromFs(),
  // A file that cannot be stat'ed has no size to start from: null, which the extractor logs
  // (`memory_extract_seed_skipped reason=size`).
  fileSize: (p) => {
    try {
      return statSync(p).size
    } catch {
      return null
    }
  },
  readSlice: (path, fromOffset, maxBytes) =>
    readTranscriptSlice(transcriptFsOnDisk, path, fromOffset, maxBytes),
  version: { read: claudeVersionReads.read, held: claudeVersionReads.last },
  shell: SHELL,
  userData: () => app.getPath('userData'),
  ptyEnv: () => buildPtyEnv(),
  resolveClaude: resolveClaudeOnDisk,
  spawn,
  kill: process.kill,
  mkdir: mkdirSync,
  now: () => Date.now(),
  log: (line) => console.warn(line)
})
/** The quit's first step (teardownAllSessions, both quit paths; lifecycle/quitFirstStep.ts). */
const quitExtractor = (): void =>
  quitFirstStep({
    disposeSend: () => sendWiring.dispose(),
    extractorQuit: () => extractor.quit(),
    log: (line) => console.warn(line)
  })
/** A deleted session's save is forgotten and its memory items and commands stay, marked `Session
 *  deleted` (pastSessions.ts `onRemove` for a Forget or a card's Delete, `onDropped` for a record a
 *  cascade or the cap dropped). */
const markMemorySessionsDeleted = (sessionIds: readonly string[]): void =>
  markSessionsDeletedInMemory(
    {
      store: memoryStore,
      commands: () => memory?.commands ?? null,
      extractor: () => extractor,
      now: () => Date.now()
    },
    sessionIds,
    (line) => console.warn(line)
  )
/** A deleted session's uploads folder goes with it (files/filesDeleted.ts); an archive keeps it. */
const markFilesSessionsDeleted = (sessionIds: readonly string[]): void =>
  markSessionsDeletedInFiles(
    () => uploadStore,
    sessionIds,
    (line) => console.warn(line)
  )
/** The past-sessions store's delete hooks: memory marks, the uploads go. */
const pastSessionsDeleteHooks = {
  onRemove: (sessionId: string): void => {
    markMemorySessionsDeleted([sessionId])
    markFilesSessionsDeleted([sessionId])
  },
  onDropped: (sessionIds: readonly string[]): void => {
    markMemorySessionsDeleted(sessionIds)
    markFilesSessionsDeleted(sessionIds)
  }
}
/** The memory push: any change, whoever made it, tells every window to list again. */
function pushMemoryChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) sendMemoryChanged(win.webContents)
}
/** The Past sessions push: any change to the listed records (a phone edit too) tells every window
 *  to list again; an open Past page does. */
function pushPastSessionsChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) sendPastSessionsChanged(win.webContents)
}

/** The rules as the engines and the launch path read them: run order + the broken ids (T-23).
 *  Empty before the store exists (smoke mode, a race against app-ready) — then no rule can fire. */
function rulesSnapshot(): RulesSnapshot {
  if (rulesStore === null) return { rules: [], brokenIds: new Set() }
  const view = rulesStore.view()
  return { rules: view.rules, brokenIds: new Set(view.brokenIds) }
}

/** The catalogs a rule may point at, bound LATE (the repo's DI style — the stores never import
 *  each other). */
function ruleLookups(): Pick<RulesStoreOptions, 'lookupTag' | 'lookupTemplate'> {
  return {
    lookupTag: (id) => tagsStore?.get(id) ?? null,
    lookupTemplate: (id) => templatesStore?.get(id) ?? null
  }
}

// The bridge mod's latest report per live session (spec 2026-10-18 §2). App-global: Context asks
// by session id; the hub's hook listener feeds it.
const sessionSetup = createSessionSetup({
  // A session on a board now: a removed or rebound-away id is not (the launched set never shrinks).
  isKnown: isSessionLive,
  // Each report snapshots the files it names and tells an open Context to ask again.
  onChange: (sessionId, report) => {
    fileHistory
      ?.snapshot(report.instructionFiles.map((f) => f.path))
      .catch(() => console.warn('[claude-watcher][mods] code=file_history_failed'))
    pushSessionSetupChanged(sessionId)
  },
  log: (line) => console.warn(line)
})
/** Context's file history; null until app-ready (it lives in userData). */
let fileHistory: FileHistory | null = null

/** The goals push: every change, whoever caused it, reaches every window (validated at source). */
function pushGoalsView(view: GoalsView): void {
  for (const win of BrowserWindow.getAllWindows()) sendGoalsChanged(win.webContents, view)
}

// Goals: the worker tools (every non-planner session) and the planner's tools over MCP on the hook
// listener (specs 2026-10-19, 2026-12-07). Tokens and proposals are memory only; config files live in userData; all three go
// with their session (window/cardState.ts). A proposal change pushes the goals view it rides in.
const goalMcp = (() => {
  const tokens = createGoalTokens()
  const log = (line: string): void => console.warn(line)
  const proposals = createProposals(() => {
    if (goalsStore !== null) pushGoalsView(goalsStore.view())
  }, log)
  return {
    tokens,
    proposals,
    configs: createMcpConfigs({
      dir: () => app.getPath('userData'),
      serverName: MCP_SERVER_NAME,
      area: 'goals',
      log,
      report: storageHealth.reporterFor('goals')
    }),
    endpoint: createMcpEndpoint({
      tokens,
      tools: createMcpTools(requireGoalsStore, proposals, liveCardWorkspace(sessionMeta)),
      serverName: MCP_SERVER_NAME,
      area: 'goals',
      log
    })
  }
})()

// The hook channel (T-D13): one secret per spawn in the URL claude's hooks and the bridge mod post
// to, memory only, app-global (the hub's hook listener checks it). Each session's `--settings`
// file carries it in userData; both follow the card (window/cardState.ts).
const hookChannel = createHookChannel()
const hookSettingsFiles = createHookSettingsFiles({
  dir: () => app.getPath('userData'),
  log: (line) => console.warn(line)
})

/** The session hub (spec 2026-11-25 §1), built once in the ready block unless SMOKE. Its stores
 *  are GETTERS: some are built later in the ready block or swapped by the quit. */
function buildSessionHub(): SessionHub {
  return createSessionHub({
    isSessionLive,
    hookChannel,
    hookSettingsFiles,
    launchedSet,
    sessionSetup,
    livePastSessions,
    orphanRegistry,
    processSessions,
    serverHealth,
    getLaunchService: () => launchService,
    getTerminalManager: () => terminalManager,
    getShellCompanions: () => shellCompanions,
    getSettingsStore: () => settingsStore,
    getTagsStore: () => tagsStore,
    getPastSessionsStore: () => pastSessionsStore,
    requireWorkspacesStore,
    rulesSnapshot,
    apiLog,
    getGoalsStore: () => goalsStore,
    goalMcp,
    memoryMcp,
    memoryActivity,
    getMemoryStore: memoryStore,
    getMemoryCommands: () => memory?.commands ?? null,
    extractor,
    filesMcp,
    sessionsMcp,
    ...(uploadStore === null || offerStore === null
      ? {}
      : { filesStores: { offers: offerStore, uploads: uploadStore } })
  })
}

// Story 3.5 (SM-2) — the ONE app-global telemetry store. Append-only JSONL in userData
// (AR-9: no database; Zod-validated + versioned; corrupt read → back up + start fresh).
// Null until AFTER app-ready (app.getPath('userData') needs ready). The hub's tracker
// is consulted by the IPC handler — reads `tracker.columnOf(id)` + `tracker.enteredColumnAt(id)`.
let telemetryStore: TelemetryStore | null = null

// The store-backed IPC registrars (ipc/registerStoreIpc.ts), each called ONCE in the ready block
// right after its store is built.
const {
  registerSettingsIpc,
  registerThemesIpc,
  registerApiIpc,
  registerTemplatesIpc,
  registerPastSessionsIpc,
  registerTagsIpc,
  registerRulesIpc,
  registerGoalsIpc,
  registerMemoryIpc,
  registerWorkspacesIpc,
  registerShortcutsIpc,
  registerTelemetryIpc
} = createStoreIpc({
  ipc,
  getSettingsStore: () => settingsStore,
  getThemeScanner: () => themeScanner,
  getThemeLifecycle: () => themeLifecycle,
  getApiTokenStore: () => apiTokenStore,
  getApiLifecycle: () => apiLifecycle,
  getTelemetryStore: () => telemetryStore,
  requireWorkspacesStore,
  requireTemplatesStore,
  requirePastSessionsStore,
  requireShortcutsStore,
  requireTagsStore,
  requireRulesStore,
  requireGoalsStore,
  getHub: () => hub,
  launchedSet,
  claudeVersionAllowsLaunch,
  proposals: goalMcp.proposals,
  hookListening: () => serverHealth.hookListening(),
  rewriteGoalsFile: (folder) => {
    if (goalsStore !== null) goalsFile?.rewrite(folder, goalsStore.view())
  },
  getMemoryStore: memoryStore,
  getMemoryCommands: () => memory?.commands ?? null,
  memoryNames,
  memoryActivity,
  memoryTurnedOff: () => extractor.memoryOff()
})

/**
 * Block the launch when claude is verifiably too old. The in-app callers throw the
 * `claude_version` CODE (`requireClaudeVersion` / `runInAppLaunch`), which the name prompt, Past
 * sessions and the dead pane map to copy where the operator is looking — main shows no native box
 * (spec 2026-09-29 §2.4). R25: the API path (`claudeVersionAllowsApiLaunch`) answers its own 503
 * `claude_version` and reuses a refusal for 30 s instead of re-probing the shell on every retry.
 * The decision lives in `createClaudeVersionGate` (claudeVersion.ts, unit-tested).
 */
const claudeVersionGate = createClaudeVersionGate({
  readRaw: claudeVersionReads.read,
  now: Date.now,
  log: (m) => console.warn(m)
})
/** The installed mod folders; each null until the install at start succeeds (or when it failed). */
const modDirs = createModDirs()
/** Each spawn's choice between the memory mod and the launch index (mods/memoryModSpawn.ts): the
 *  `Memory recall` setting, the installed folder and the claude version, read at each spawn. */
const memoryModChoice = createMemoryModChoice({
  settings: () => settingsStore?.get() ?? DEFAULT_SETTINGS,
  installedDir: modDirs.memory,
  exists: isExistingDirectory,
  version: () => claudeVersionGate.lastVersion(),
  log: (line) => console.warn(line)
})
function claudeVersionAllowsLaunch(): boolean {
  return claudeVersionGate.allowsInteractiveLaunch()
}
function claudeVersionAllowsApiLaunch(): boolean {
  return claudeVersionGate.allowsApiLaunch()
}

/**
 * What an API or remote command may reach (`api/registry.ts` `ApiContext`), built once per listener
 * start and once for the phone's sessions. Read at call time: the stores and the hub come and go
 * with app-ready and quit.
 */
function buildCommandContext(): ApiContext {
  const sessionServiceDeps: SessionServiceDeps = {
    getHub: () => hub,
    getTerminalManager: () => terminalManager,
    getPastSessionsStore: () => pastSessionsStore,
    getLaunchService: () => launchService,
    getShellCompanions: () => shellCompanions
  }
  return {
    // Session truth is the hub's; with no window attached (gone, or not ready yet) the hub
    // gives no board seam and the reads answer `no_window` (503, retryable) instead of
    // inventing a board of its own.
    seam: () => hub?.apiSeam() ?? null,
    // A create spawns in main (`hub.launchAndSpawn`), so it needs no window. No hub (SMOKE)
    // launches nothing: the create answers `no_window` as it always did there.
    launcher: () => hub?.launchSeam() ?? null,
    // NARROW on purpose (`Pick<…, 'get'>` / `'activeId' | 'get'`): the API reads the
    // operator's own config, it is never a second write path into it.
    templates: requireTemplatesStore(),
    // Read only, to resolve a template's prompt from the shortcut it links to.
    shortcuts: requireShortcutsStore(),
    workspaces: requireWorkspacesStore(),
    // The SAME version gate the in-app launch runs, so an API create cannot spawn a claude
    // the `+ New session` popover would refuse — but its API face: no desktop error box
    // (the caller gets 503 `claude_version`) and no shell probe per retry (R25).
    claudeVersionAllowsLaunch: claudeVersionAllowsApiLaunch,
    // UX-11 — `409 folder_missing` before the launch, never a 201 for a card that dies.
    isDirectory: isExistingDirectory,
    // SEC-6 — the same bind signal `hookSettingsPathForSpawn` (ipc/registerLaunchIpc.ts) reads:
    // no bind, no create.
    hooksListening: () => serverHealth.hookListening(),
    now: Date.now,
    spawnTimeoutMs: API_SPAWN_TIMEOUT_MS,
    log: apiLog,
    // The hub's reads and its one launch (spec 2026-11-25 §8). No hub (SMOKE) answers empty and
    // refuses a launch: the remote is never wired there either.
    hub: {
      remoteSessions: () => hub?.remoteSessions() ?? [],
      launchAndSpawn: (req) => {
        if (hub === null) throw new Error('hub not initialized')
        return hub.launchAndSpawn(req)
      },
      respawnDead: (terminalId) => hub?.respawnDead(terminalId) ?? 'unknown_terminal',
      hasSession: (sessionId) => hub?.hasSession(sessionId) ?? false
    },
    sessionService: createSessionService(sessionServiceDeps, (terminalId) =>
      hub?.terminalGone(terminalId)
    ),
    // The distinct folders of the live cards and the archived records, from main's own records.
    recentFolders: () =>
      recentFolders(
        (hub?.list() ?? []).map((s) => ({ folder: s.projectPath, at: s.launchedAt ?? 0 })),
        (pastSessionsStore?.list() ?? []).map((r) => ({ folder: r.cwd, at: r.endedAt }))
      ),
    // Past sessions for the phone and the local API: the store's own list, and the desktop's Open
    // through the launch IPC (`LaunchIpc.openPast`, the same seams `CH.pastSessionOpen` binds).
    pastSessions: {
      list: () => pastSessionsStore?.list() ?? [],
      open: (id) => {
        if (launchIpc === null) throw new Error('launch service not initialized')
        return launchIpc.openPast(id)
      }
    },
    // The phone's Chat view: no hub (SMOKE) has no session, so every target is not found.
    chat: {
      page: (target, before) =>
        chatService?.page(target, before) ?? Promise.resolve(CHAT_NO_SERVICE),
      item: (target, itemId) =>
        chatService?.item(target, itemId) ?? Promise.resolve(CHAT_NO_SERVICE)
    },
    // Scripted sessions (`sessions.send`): the one send core's adapter, the MCP tool's too.
    sendToSession: sendWiring.sendToSession,
    // The phone's Chat Send and Stop (`chat.send`, `chat.stop`): the same wiring's phone door.
    phoneChat: { send: sendWiring.sendFromPhone, stop: sendWiring.stopFromPhone },
    // The phone's one tag write (`sessions.tag`, `past.tag`): the same core the desktop's
    // `CH.sessionTag` / `CH.pastSessionTag` run. No hub (SMOKE) has no live session.
    tagToggle: buildTagToggle({
      hub: () => hub,
      pastSessions: requirePastSessionsStore,
      tags: requireTagsStore
    })
  }
}
// External links — the ONE opener. `shell.openExternal` is the cross-platform call (xdg-open on
// Linux, `open` on macOS, ShellExecute on Windows); the gate in front of it allows http(s) only.
const externalLinks = createExternalLinks({ openExternal: (url) => shell.openExternal(url) })

// The main window (window/createWindow.ts) — built at app-ready and again from `activate`.
const createWindow = makeCreateWindow({
  smoke: SMOKE,
  icon,
  preloadPath: join(__dirname, '../preload/index.js'),
  rendererSource: RENDERER_SOURCE,
  quitGuardState,
  externalLinks,
  ptys,
  getSettingsStore: () => settingsStore,
  getApiLifecycle: () => apiLifecycle,
  getRemote: () => remote,
  getThemeLifecycle: () => themeLifecycle,
  getHub: () => hub,
  teardownWindowTerminals,
  rendererLoaded: (wc) => extractResults.ready(wc)
})

// The app-level registrars (ipc/registerAppIpc.ts), each called ONCE in the ready block.
const { registerServerHealthIpc, registerLinksIpc, registerClipboardIpc, registerQuitIpc } =
  createAppIpc({
    ipc,
    serverHealth,
    storageHealth,
    externalLinks,
    quitGuardState,
    archiveLiveSessions,
    quitExtractor,
    getTerminalManager: () => terminalManager,
    getHub: () => hub,
    launchedSet
  })

// ── GPU ON (re-enabled 2026-09-22) ─────────────────────────────────────────────────────────────
//
// Hardware acceleration is ON. From 2026-08-03 to 2026-09-22 this block called
// `app.disableHardwareAcceleration()` + `disable-software-rasterizer`, because an `amdgpu` shader
// page fault inside our own GPU process hung the graphics ring, and the ring reset killed every
// live WebGL context at once — every open terminal went blank while its PTY stayed healthy
// (2026-07-31 and 2026-08-03; faulting device: the AMD integrated GPU, 05:00.0).
//
// Why it is back: the host is now pinned to the NVIDIA dGPU, and the GPU process renders there —
// checked 2026-09-22 from the GPU process's open files (`/dev/nvidia0` + renderD128, the NVIDIA
// node) with the driver working (615.71, kernel 6.18.52). Do not trust `getGPUInfo()`'s
// `active` flag for this: it named the AMD card while the NVIDIA one did the rendering.
// The software compositor also had a visible cost: a backdrop blur there reads only inside its
// own box, so the sharp page showed through near every edge of a glass panel.
//
// If the terminals start blanking again, read the kernel log first
// (`journalctl -k | grep -E "amdgpu|NVRM"`): a GPU fault named `claude-watcher` means the GPU
// process landed on a card that faults, and the switches above are the known workaround.
// EmbeddedTerminal's onContextLoss recovery (dispose → re-fit → full redraw) is the net.
// [.claude/rules/terminal.md]

// Chromium draws some widgets ITSELF — the `<select>` popup list above all — from the NATIVE
// theme, not from the page, and on Linux that popup reads the DESKTOP's GTK theme: on a light
// desktop it came up white with a blue highlight, floating over a dark dialog, no matter what the
// page's own CSS said. `themeSource = 'dark'` is what tells Chromium to draw its own surfaces
// dark (and makes `prefers-color-scheme: dark` true in the renderer). Set before `ready`, so the
// first window never paints a light popup.
// Changed 2026-09-20 — this comment used to also cite a fixed `:root { color-scheme: dark }` in
// main.css as "necessary but not sufficient". That declaration is GONE: custom themes
// (`src/main/themes/`) can be light, so a color-scheme fixed to `dark` would pin a light theme's
// page to dark scrollbars/form controls. `hooks/useApplyTheme.ts` now sets
// `documentElement.style.colorScheme` from the APPLIED theme's own `colorScheme` on every apply
// instead. This line is now ONLY the pre-window default — `nativeTheme.themeSource` is re-set the
// same way, by `themeLifecycle`, from the applied theme's `colorScheme` on every apply (start,
// theme change, and Reload themes).
nativeTheme.themeSource = 'dark'

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
app
  .whenReady()
  .then(async () => {
    // A second instance is already exiting (UX-04): build nothing, bind nothing.
    if (!IS_PRIMARY_INSTANCE) return

    // The bridge mod and the memory mod (spec 2026-10-18 §1.2, memory phase 3): copied into
    // userData now, awaited before the window opens, so no launch can race them. Never rejects; a
    // failed install leaves its dir null (fail open) and never stops the other.
    const modsInstalled = installAppMods({
      sourceDirOf: (name) =>
        modSourceDir({
          name,
          isPackaged: app.isPackaged,
          resourcesPath: process.resourcesPath,
          mainDir: __dirname
        }),
      userDataDir: app.getPath('userData'),
      fs: nodeModFs,
      report: storageHealth.reporterFor('bridge_mod'),
      log: (line) => console.warn(line)
    }).then((dirs) => modDirs.set(dirs))
    fileHistory = createFileHistory({
      dir: join(app.getPath('userData'), FILE_HISTORY_DIR),
      fs: nodeFileHistoryFs,
      now: Date.now,
      newId: randomUUID,
      report: storageHealth.reporterFor('file_history'),
      log: (line) => console.warn(line)
    })
    registerContextIpc(
      ipc,
      createContextHandlers({
        setup: sessionSetup,
        history: fileHistory,
        fs: nodeContextFs,
        openPath: (path) => shell.openPath(path)
      })
    )
    // Set app user model id for windows. CANONICAL appId = `com.claudewatcher.app` (Story 2.3
    // AC-6): must match `electron-builder.yml` (`appId`) + the `.desktop` file's
    // `StartupWMClass`/filename so the tray + notification OS identity is consistent. [FROZEN #5;
    // AR-10]
    electronApp.setAppUserModelId('com.claudewatcher.app')

    // No default menu: its accelerators (Ctrl+R reload, …) ate keys claude needs, and a reload
    // left the board without a snapshot (UX-16 / R2). F12 toggles DevTools in dev only.
    const menuTemplate = applicationMenuTemplate(process.platform)
    Menu.setApplicationMenu(menuTemplate === null ? null : Menu.buildFromTemplate(menuTemplate))
    if (is.dev) {
      app.on('browser-window-created', (_, window) => {
        installDevToolsToggle(window.webContents)
      })
    }

    // Register PTY/smoke IPC ONCE (Review F1) — not per-window, so app.activate
    // re-creating a window cannot throw on duplicate ipcMain.handle nor stack
    // ipcMain.on listeners.
    registerPtyIpc({
      ipc,
      smoke: SMOKE,
      smokeOut: SMOKE_OUT,
      shell: SHELL,
      ptys,
      getApiLifecycle: () => apiLifecycle,
      bundledThemes,
      bridgeModDir: modDirs.bridge,
      memoryModDir: modDirs.memory
    })

    // Story 2.4 — build the ONE app-global settings store AFTER app-ready (electron-store
    // needs userData) and register its IPC ONCE (app-global, not per-window). Construction
    // fails closed on a corrupt persisted read (backs up + starts fresh — never crashes); a
    // total failure to even build the store degrades to an in-memory-only store so the app
    // still runs (never-crash). Smoke mode skips persistence (no electron-store on the gate
    // box path) — the in-memory default keeps the smoke harness untouched.
    try {
      settingsStore = SMOKE
        ? createSettingsStore()
        : createSettingsStore({
            blobStore: createElectronSettingsBlobStore(),
            defaults: PROFILE_SETTINGS_DEFAULTS,
            report: storageHealth.reporterFor('settings')
          })
    } catch {
      // Code ONLY — never the error. A JSON SyntaxError message QUOTES the offending file
      // content, which can carry an operator path (zod-boundaries.md never-log-the-value).
      console.error('[c9watch][settings] code=settings_store_init_failed (using in-memory)')
      storageHealth.report('settings', 'read_failed')
      settingsStore = createSettingsStore({ defaults: PROFILE_SETTINGS_DEFAULTS })
    }
    registerSettingsIpc()

    // Custom themes — the scanner over <userData>/themes plus the bundled, read-only themes, and the
    // apply lifecycle. The push goes to
    // every window (a single window today); `nativeTheme.themeSource` follows the bundle.
    themeScanner = createThemeScanner({
      dir: join(app.getPath('userData'), 'themes'),
      bundled: bundledThemes()
    })
    themeLifecycle = createThemeLifecycle({
      load: (id, wallpaperId) => (themeScanner as ThemeScanner).load(id, wallpaperId),
      push: (bundle) => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.webContents.isDestroyed()) win.webContents.send(CH.themeApplied, bundle)
        }
      },
      setNativeTheme: (scheme) => {
        nativeTheme.themeSource = scheme
      }
    })
    registerThemesIpc()

    try {
      workspacesStore = SMOKE
        ? createWorkspacesStore({ hasLiveSessions, cascade })
        : createWorkspacesStore({
            blobStore: createElectronWorkspacesBlobStore(),
            hasLiveSessions,
            cascade,
            report: storageHealth.reporterFor('workspaces')
          })
    } catch {
      // Code ONLY — never the error: a SyntaxError message quotes file content, and a
      // workspaces blob carries operator names and a default cwd.
      console.error('[claude-watcher][workspaces] code=workspaces_store_init_failed (in-memory)')
      storageHealth.report('workspaces', 'read_failed')
      workspacesStore = createWorkspacesStore({ hasLiveSessions, cascade })
    }
    registerWorkspacesIpc()

    // Rules — T-17: a rule never silently loses the template it points at. rulesStore does not
    // exist yet at this point (constructed after tagsStore below), but this reads it LIVE (a
    // closure over the module-level `let`), so it is correct once app startup finishes wiring
    // every store — the same late-binding style as `hasLiveSessions`/`cascade` above.
    const ruleRefCount = (id: string): number => rulesStore?.countTemplateRefs(id) ?? 0
    // §1.4 — narrowing a used template's scope is refused (the same check tags run for T-16).
    const templateRuleRefs = (id: string): TemplateRuleRef[] => rulesStore?.refsToTemplate(id) ?? []
    // F8 — a template's prompt link must name a fitting shortcut, and a shortcut a link names cannot
    // be deleted or edited out of fit. shortcutsStore is built later; both read LIVE.
    const { shortcutLookup, templatesUsing } = promptLinkLookups({
      templates: () => templatesStore,
      shortcuts: () => shortcutsStore
    })
    try {
      templatesStore = SMOKE
        ? createTemplatesStore({ ruleRefCount, ruleRefs: templateRuleRefs, shortcutLookup })
        : createTemplatesStore({
            blobStore: createElectronTemplatesBlobStore(),
            ruleRefCount,
            ruleRefs: templateRuleRefs,
            shortcutLookup,
            report: storageHealth.reporterFor('templates')
          })
    } catch {
      // Code ONLY — never the error (see the settings catch above: a SyntaxError message
      // quotes file content, and a template blob carries operator cwds and names).
      console.error('[claude-watcher][templates] code=templates_store_init_failed (in-memory)')
      storageHealth.report('templates', 'read_failed')
      templatesStore = createTemplatesStore({
        ruleRefCount,
        ruleRefs: templateRuleRefs,
        shortcutLookup
      })
    }
    registerTemplatesIpc()

    // Rules — T-16: a tag any rule references cannot be deleted; narrowing a used tag's scope
    // is refused. Same late-binding as ruleRefCount above.
    const ruleRefs = (id: string): TagRuleRef[] => rulesStore?.refsToTag(id) ?? []
    try {
      tagsStore = SMOKE
        ? createTagsStore({ ruleRefs })
        : createTagsStore({
            blobStore: createElectronTagsBlobStore(),
            ruleRefs,
            report: storageHealth.reporterFor('tags')
          })
    } catch {
      // Code ONLY — never the error: a SyntaxError message quotes file content, and a tags blob
      // carries operator names.
      console.error('[claude-watcher][tags] code=tags_store_init_failed (in-memory)')
      storageHealth.report('tags', 'read_failed')
      tagsStore = createTagsStore({ ruleRefs })
    }
    registerTagsIpc()

    try {
      rulesStore = SMOKE
        ? createRulesStore(ruleLookups())
        : createRulesStore({
            ...ruleLookups(),
            blobStore: createElectronRulesBlobStore(),
            report: storageHealth.reporterFor('rules')
          })
    } catch {
      // Code ONLY — never the error: a SyntaxError message quotes file content, and a rules blob
      // carries operator names and patterns.
      console.error('[claude-watcher][rules] code=rules_store_init_failed (in-memory)')
      storageHealth.report('rules', 'read_failed')
      rulesStore = createRulesStore(ruleLookups())
    }
    registerRulesIpc()

    goalsFile = SMOKE
      ? null
      : createGoalsFileExporter({
          fs: nodeGoalsFileFs,
          log: (message) => console.warn(message),
          reportOrphan: () => storageHealth.report('goals_file', 'write_failed')
        })
    const fileHooks =
      goalsFile === null
        ? {}
        : { afterChange: goalsFile.afterChange, fileProblems: goalsFile.problems }
    try {
      if (SMOKE) {
        goalsStore = createGoalsStore({ proposals: goalMcp.proposals.list })
      } else {
        // Built here, never hoisted: a non-JSON open error (EACCES) must reach this `catch`, and
        // SMOKE never opens the real file. The copy is the one-time memory cleanup's backup.
        const goalsBlob = createElectronGoalsBlobStore()
        goalsStore = createGoalsStore({
          blobStore: goalsBlob,
          backupCopy: () => goalsBlob.copy('pre-regroup'),
          report: storageHealth.reporterFor('goals'),
          proposals: goalMcp.proposals.list,
          ...fileHooks
        })
      }
    } catch {
      // Code ONLY — never the error: a SyntaxError message quotes file content, and a goals blob
      // carries operator names and task titles.
      console.error('[claude-watcher][goals] code=goals_store_init_failed (in-memory)')
      storageHealth.report('goals', 'read_failed')
      goalsStore = createGoalsStore({ proposals: goalMcp.proposals.list, ...fileHooks })
    }
    goalsFile?.check(goalsStore.view())
    goalsStore.onChange(pushGoalsView)
    registerGoalsIpc()
    // Every token in a file the last run left died with it. Not under SMOKE: smoke shares the
    // default userData and skips the single-instance lock, so a running app's files are live.
    // The one sweep for every MCP server: the memory server's files share this folder.
    if (!SMOKE) {
      goalMcp.configs.clearStale()
      // The same for the hook settings files (their channel tokens died with the last run), and
      // the one shared file earlier builds wrote.
      hookSettingsFiles.clearStale()
      removeLegacyHookSettings(app.getPath('userData'), (line) => console.warn(line))
    }

    // The file transfer's stores — before the past-sessions store (a load that drops records
    // removes their uploads) and the hub. Not under SMOKE (the upload store sweeps userData).
    if (!SMOKE) {
      uploadStore = createUploadStore({
        dir: app.getPath('userData'),
        now: () => Date.now(),
        report: storageHealth.reporterFor('uploads'),
        log: (line) => console.warn(line)
      })
      offerStore = createOfferStore({
        now: () => Date.now(),
        random: () => randomBytes(16).toString('hex'),
        userData: app.getPath('userData'),
        // The native realpath: it returns the on-disk case the fence compares (offerStore.ts).
        fs: { realpath: realpathSync.native, stat: statSync, access: accessSync }
      })
    }

    // Memory — after tags and goals (its filters name them). Not under SMOKE (memoryStartup.ts).
    memory = openMemory({
      smoke: SMOKE,
      file: join(app.getPath('userData'), MEMORY_DB_FILE),
      now: () => Date.now(),
      newId: randomUUID,
      report: storageHealth.reporterFor('memory'),
      log: (line) => console.warn(line),
      activity: memoryActivity,
      onChange: pushMemoryChanged
    })
    registerMemoryIpc()

    try {
      shortcutsStore = SMOKE
        ? createShortcutsStore({ templatesUsing })
        : createShortcutsStore({
            blobStore: createElectronShortcutsBlobStore(),
            templatesUsing,
            report: storageHealth.reporterFor('shortcuts')
          })
    } catch {
      // Code ONLY — never the error: a SyntaxError message quotes file content, and a shortcuts
      // blob carries operator phrases.
      console.error('[claude-watcher][shortcuts] code=shortcuts_store_init_failed (in-memory)')
      storageHealth.report('shortcuts', 'read_failed')
      shortcutsStore = createShortcutsStore({ templatesUsing })
    }
    registerShortcutsIpc()

    // Past sessions — after the workspaces store: a record may only name a workspace that exists.
    const workspaceExists = (id: string): boolean => workspacesStore?.get(id) !== null
    // R50: each record's memory state has its own file; one that cannot be opened is reported
    // and kept in memory for this run, and the Past sessions themselves still load.
    let memoryBlobStore: PastSessionsMemoryBlobStore | undefined
    if (!SMOKE) {
      try {
        memoryBlobStore = createElectronPastSessionsMemoryBlobStore()
      } catch {
        // Code ONLY — never the error: a SyntaxError message quotes file content.
        console.error('[claude-watcher][past-sessions] code=past_sessions_memory_init_failed')
        storageHealth.report('past_sessions_memory', 'read_failed')
      }
    }
    try {
      pastSessionsStore = SMOKE
        ? createPastSessionsStore({ workspaceExists, hasTranscript: archiveHasTranscript })
        : createPastSessionsStore({
            blobStore: createElectronPastSessionsBlobStore(),
            ...(memoryBlobStore === undefined ? {} : { memoryBlobStore }),
            workspaceExists,
            hasTranscript: archiveHasTranscript,
            report: storageHealth.reporterFor('past_sessions'),
            reportMemory: storageHealth.reporterFor('past_sessions_memory'),
            ...pastSessionsDeleteHooks
          })
    } catch {
      // Code ONLY — never the error: a SyntaxError message quotes file content, and a record
      // carries operator names and cwds.
      console.error(
        '[claude-watcher][past-sessions] code=past_sessions_store_init_failed (in-memory)'
      )
      storageHealth.report('past_sessions', 'read_failed')
      pastSessionsStore = createPastSessionsStore({
        workspaceExists,
        hasTranscript: archiveHasTranscript,
        ...pastSessionsDeleteHooks
      })
    }
    registerPastSessionsIpc()
    wirePastSessionsChanged(pastSessionsStore, pushPastSessionsChanged)

    // The one-time memory cleanup (memory/sessionGoalStart.ts), before the catch-up can save.
    regroupMemoryTasks({
      goals: goalsStore,
      record: (id) => pastSessionsStore?.get(id) ?? null,
      now: () => Date.now(),
      log: (line) => console.warn(line)
    })

    // Memory's catch-up for the saves the last run owed (it also reads the rest of a session whose
    // save stopped on `more`, R22). Only now: it needs the memory database, the goals store (a
    // task candidate with no goals store is lost for good) and the past-sessions store. With
    // Memory off, each owed save is dropped and its record says `off` (D24). Under SMOKE memory
    // never opens, so it does nothing.
    startMemoryCatchUp()

    // Story 3.5 (SM-2) — build the ONE app-global telemetry store AFTER app-ready
    // (app.getPath('userData') needs ready) and register the telemetry IPC ONCE.
    // Construction fails closed on a corrupt persisted JSONL (backs up + starts fresh —
    // never crashes); a total failure degrades to an in-memory-only store so the app still
    // runs (never-crash, mirrors settingsStore construction above). Smoke mode skips
    // persistence (in-memory line store — keeps the smoke harness from writing userData).
    try {
      telemetryStore = SMOKE
        ? createTelemetryStore()
        : createTelemetryStore({
            lineStore: createFsTelemetryLineStore(app.getPath('userData'))
          })
    } catch (err) {
      // The error's code only: an fs message quotes the userData path (Semgrep log-parsed-input).
      const errno = err instanceof Error && 'code' in err ? String(err.code) : 'unknown'
      console.error(
        `[c9watch][telemetry] code=telemetry_store_init_failed errno=${errno} (using in-memory)`
      )
      telemetryStore = createTelemetryStore()
    }
    registerTelemetryIpc()

    // Story 3.1 (FR-10) — build the terminal manager + register its lifecycle IPC ONCE
    // (app-global, not per-window; mirrors registerSettingsIpc). The MessagePort byte path
    // is wired per terminal:open. Smoke mode does not open embedded terminals (the smoke
    // drives the Story-0.1 single-PTY window.pty path via SmokeCockpit — unchanged), so this
    // registration is harmless there.
    terminalManager = registerTerminalIpc({
      ipc,
      shell: SHELL,
      getHub: () => hub,
      orphanRegistry,
      getTerminalManager: () => terminalManager,
      getLaunchService: () => launchService,
      getShellCompanions: () => shellCompanions,
      operatorInput
    })

    // The drive and e2e profiles' fake-phone hook (`CH.driveFakePhoneView`): registered by `registerDriveIpc`
    // in those profiles only (guard `tests/main/driveIpc.guard.test.ts`).
    registerDriveIpc(PROFILE.name, { ipc, getHub: () => hub })

    // Story 3.2 (FR-11) — register the launch IPC ONCE (after the terminal manager exists, since
    // the launch service spawns through it). Mirrors registerTerminalIpc single-registration.
    const launch = registerLaunchIpc({
      ipc,
      shell: SHELL,
      serverHealth,
      getHub: () => hub,
      launchedSet,
      runningElsewhere,
      hasTranscript,
      readTranscriptInfo,
      claudeVersionAllowsLaunch,
      hookChannel,
      hookSettingsFiles,
      bridgeMod: {
        installedDir: modDirs.bridge,
        claudeVersion: () => claudeVersionGate.lastVersion(),
        hookPort: PROFILE.hookPort,
        onSkip: (sessionId, reason) => sessionSetup.markUnavailable(sessionId, reason)
      },
      goalSpawnExtras: (sessionId, goalLaunch, resume, previousSessionId) =>
        goalSpawnExtras(
          {
            store: requireGoalsStore(),
            mcp: {
              hookListening: () => serverHealth.hookListening(),
              tokens: goalMcp.tokens,
              configs: goalMcp.configs,
              url: GOALS_MCP_URL,
              // A resume after a restart reads the flag the archive stored on the record (a
              // resume in the same run asks `tokens.markDoneFor` first).
              pastTasksMarkDone: (id) => pastTasksMarkDone(pastSessionsStore, id),
              log: (line) => console.warn(line)
            },
            sessionName: (id) =>
              sessionNameOf(
                {
                  liveName: (x) => sessionMeta(x)?.sessionName,
                  record: (x) => pastSessionsStore?.get(x) ?? null
                },
                id
              )
          },
          sessionId,
          goalLaunch,
          resume,
          previousSessionId
        ),
      memorySpawnExtras: (sessionId, launch, previousSessionId) =>
        memorySpawnExtras(
          {
            enabled: memoryEnabled,
            hookListening: () => serverHealth.hookListening(),
            store: memoryStore,
            // The index lists the folder's open tasks from the live goals view.
            tasks: () => goalsStore?.view() ?? null,
            now: () => Date.now(),
            names: memoryNames,
            tokens: memoryMcp.tokens,
            configs: memoryMcp.configs,
            url: MEMORY_MCP_URL,
            activity: memoryActivity,
            recallMod: memoryModChoice,
            recall: memoryMcp.recall,
            log: (line) => console.warn(line)
          },
          sessionId,
          launch,
          previousSessionId
        ),
      // Files: the uploads folder while the phone remote is on, the files server while the hook
      // listener is ours too (files/filesLaunch.ts). No upload store (SMOKE): the switch is off.
      filesSpawnExtras: (sessionId, previousSessionId) =>
        filesSpawnExtras(
          {
            enabled: () => remote?.enabled() ?? false,
            hookListening: () => serverHealth.hookListening(),
            tokens: filesMcp.tokens,
            configs: filesMcp.configs,
            url: FILES_MCP_URL,
            uploadsRoot: () => {
              if (uploadStore === null) throw new Error('upload store not initialized')
              return uploadStore.root()
            },
            log: (line) => console.warn(line)
          },
          sessionId,
          previousSessionId
        ),
      // Scripted sessions: `send_to_session` for a launch with `Can send to sessions` while the
      // hook listener is ours (send/sessionsLaunch.ts); `canSend` comes off the durable override.
      sessionsSpawnExtras: sessionsSpawnLink({
        hookListening: () => serverHealth.hookListening(),
        tokens: sessionsMcp.tokens,
        configs: sessionsMcp.configs,
        url: SESSIONS_MCP_URL,
        log: (line) => console.warn(line)
      }),
      // A Reopen carries the memory goal and the planner record; a planner spawn records its goal.
      carrySessionGoal: (prev, next) =>
        memoryStep(
          (line) => console.warn(line),
          'memory_goal_carry_failed',
          () => goalsStore?.carrySessionGoal(prev, next)
        ),
      notePlanner: (sessionId, goalId) =>
        memoryStep(
          (line) => console.warn(line),
          'memory_planner_note_failed',
          () => goalsStore?.notePlanner(sessionId, goalId)
        ),
      // A resume of a session with no memory save row starts its save at the transcript's end.
      memoryResumed: (sessionId, workspaceId) => extractor.resumed(sessionId, workspaceId),
      activeWorkspaceId: () => requireWorkspacesStore().activeId(),
      claudeAutoMemory: () => (settingsStore?.get() ?? DEFAULT_SETTINGS).claudeAutoMemory,
      isSessionLive,
      getTerminalManager: () => terminalManager,
      getPastSessionsStore: () => pastSessionsStore,
      getTagsStore: () => tagsStore,
      requireWorkspacesStore,
      requireTemplatesStore,
      requireShortcutsStore,
      requirePastSessionsStore,
      requireTagsStore
    })
    launchService = launch.launchService
    shellCompanions = launch.shellCompanions
    launchIpc = launch

    // Ctrl+click on a path in a terminal (links/filePaths.ts): main resolves it against its own
    // record of the terminal's folder; a runnable file is shown in its folder, never opened.
    registerFilePathIpc(ipc, {
      folderOf: (terminalId) =>
        terminalFolder(
          {
            sessionIdForTerminal: (t) => hub?.sessionIdForTerminal(t) ?? null,
            projectPathOf: (id) => hub?.getSession(id)?.projectPath ?? null,
            cwdFor: (t) => shellCompanions?.cwdFor(t) ?? null
          },
          terminalId
        ),
      home: homedir(),
      isFile: isExistingFile,
      isRunnable: (path) => isRunnable(path),
      openPath: (path) => shell.openPath(path),
      showItemInFolder: (path) => shell.showItemInFolder(path),
      log: (line) => console.warn(line)
    })

    // Story 4.2 (FR-14) — register the quit-guard IPC ONCE (app:request-quit, quit:confirm,
    // quit:cancel). Single-registration mirrors the established pattern above.
    registerQuitIpc()

    // Terminal clipboard feature — register the clipboard text bridge ONCE (clipboard:read-text,
    // clipboard:write-text). Power stays in MAIN; renderer reaches it via window.clipboard.*.
    registerClipboardIpc()
    registerLinksIpc()
    registerServerHealthIpc()

    // Programmatic API — build the token store + the listener's lifecycle, and register the token
    // IPC ONCE. NOTHING BINDS HERE: `apiLifecycle.apply` is the only thing that starts a listener,
    // and the first apply rides the main window's `did-finish-load` (createWindow) — see the
    // comment there for why it is not applied on this tick. The token file is not written until
    // something asks for the token (a bind, or the Settings panel), so an app with the API off
    // never mints one.
    apiTokenStore = createApiTokenStore({ dir: app.getPath('userData'), log: apiLog })
    // Resolved ONCE, not per request: `require.resolve` walks node_modules and `/docs` asks for its
    // three assets on every load. Null (a pruned/broken install) degrades `/docs` to a 503 and
    // leaves the rest of the API untouched.
    const swaggerDistDir = resolveSwaggerDistDir()
    apiLifecycle = createApiLifecycle({
      start: (port, onListening, onError) => {
        const store = apiTokenStore
        // The lifecycle CONTAINS a throwing `start` (logs `code=listen_failed`, stays stopped), so
        // this is a refusal to serve without a token, not a crash.
        if (store === null) throw new Error('api token store not initialized')
        // `/openapi.json` is PUBLIC, and building the document runs six `z.toJSONSchema`
        // conversions — work an unauthenticated caller could ask for in a loop. So it is built
        // once and held, keyed by the port that ends up in `servers[0].url`.
        //
        // INVALIDATION is the key, not a hand-written reset: the port is the REQUESTED one until
        // the bind reports and the BOUND one after (they differ whenever `apiPort` is 0), so the
        // first request arriving inside that window cannot pin a stale URL — the key changes and
        // the document is rebuilt exactly once more. A restart or a stop builds a NEW `start`
        // closure, and with it a new empty cache, so there is nothing else to invalidate.
        let openApiCache: { port: number; doc: Record<string, unknown> } | null = null
        const docs = createDocsRoutes({
          openapi: () => {
            const docPort = apiLifecycle?.port() ?? port
            if (openApiCache === null || openApiCache.port !== docPort) {
              openApiCache = {
                port: docPort,
                doc: buildOpenApiDocument(apiCommands, { port: docPort, version: app.getVersion() })
              }
            }
            return openApiCache.doc
          },
          swaggerDistDir,
          log: apiLog
        })
        const server: ApiServer = createApiServer({
          commands: apiCommands,
          context: buildCommandContext(),
          // A GETTER, never the value: a Regenerate takes effect on the very next request, with no
          // restart and without dropping the open streams.
          token: () => store.current(),
          publicRoutes: docs,
          port,
          onListening,
          onError,
          log: apiLog
        })
        return server
      },
      log: apiLog,
      onState: (state) => serverHealth.setApi(state)
    })
    // SMOKE — force the listener up on an EPHEMERAL port so the packaged binary proves that
    // `/docs` and `/openapi.json` are reachable from inside the asar (the smoke-report handler
    // fetches both and the runner gates on them). Port 0 is main-owned smoke input, not a
    // settings write, so the settings schema's 1024 floor is not involved; the host is still
    // 127.0.0.1. The smoke settings store is in-memory with `apiEnabled: false`, so this explicit
    // apply is the only thing that binds here — and it is also why the first settings-driven
    // apply (createWindow's `did-finish-load`) is skipped in SMOKE: applying a disabled setting
    // would stop this listener before the verdict is taken.
    if (SMOKE) apiLifecycle.apply({ apiEnabled: true, apiPort: 0 })
    registerApiIpc()

    // The phone remote — nothing binds here either: the stored switch is applied on the window's
    // first `did-finish-load` (createWindow). Does nothing under SMOKE.
    remote = wireRemote({
      dir: app.getPath('userData'),
      ipc,
      push: pushRemoteState,
      report: storageHealth.reporterFor('remote'),
      smoke: SMOKE,
      // The file routes and the offer list (spec 2026-11-27); none under SMOKE.
      ...(uploadStore === null || offerStore === null
        ? {}
        : { files: { uploads: uploadStore, offers: offerStore } }),
      // The tag list and the Past change signal each socket pushes (spec 2026-12-10).
      ...(tagsStore === null ? {} : { tags: tagsStore }),
      ...(pastSessionsStore === null ? {} : { pastSessions: pastSessionsStore }),
      // Read when the first phone connects: the hub, the manager and the stores exist by then.
      sessionDeps: () =>
        hub === null || terminalManager === null
          ? null
          : {
              hub,
              terminals: terminalManager,
              commands: remoteCommands,
              context: buildCommandContext(),
              appVersion: app.getVersion(),
              activity: createChatActivity({ hub, terminals: terminalManager })
            }
    })

    await modsInstalled

    // NOTE: there is NO hook registration step — not here, not per-launch. The hook block is
    // handed to each spawned `claude` via `--settings` from the app's own data dir, one private
    // file per session (hookSettingsPathForSpawn, ipc/registerLaunchIpc.ts). The app writes into
    // no project and no user settings file.
    //
    // It does NOT clean up after the retired merger either: blocks that merger left in a
    // project's `.claude/settings.local.json` are the OPERATOR's to remove. They reach nothing
    // — they post to the bare URL, which has no channel token and is answered 401 — so one
    // prompt still yields exactly one accepted POST. Deleting an operator's settings entries
    // unasked would be a worse footprint than the one this change removes.

    // The session hub — before the window, so session truth never depends on it (spec
    // 2026-11-25 §1). Its hook listener binds here. None under SMOKE.
    if (!SMOKE) {
      hub = buildSessionHub()
      chatService = createChat({
        hub,
        past: { has: (id) => pastSessionsStore?.get(id) != null },
        log: (line) => console.warn(line)
      })
    }

    createWindow()

    app.on('activate', function () {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
  // whenReady() rejecting is catastrophic + rare; surface it rather than letting
  // it float (no-floating-promises). [Story 0.3 Task 6 — type-checked lint]
  .catch((err) => {
    console.error('[c9watch] app failed to become ready', err)
    app.quit()
  })

// Story 4.2 (FR-14) — REFACTORED `before-quit`: the combined guard-then-teardown handler.
//
// Story 4.1 had an unconditional teardown here. Story 4.2 makes it CONDITIONAL (the guard gate):
//   - If a real quit is already in progress (isQuitting=true) → short-circuit and return.
//     Electron processes `before-quit` synchronously before the quit proceeds; the re-entrant
//     call (from quitConfirm's app.quit() or handleBeforeQuit's proceedQuit) sees isQuitting=true
//     and returns immediately so teardown is NOT called twice.
//   - If nothing live (total===0) → set isQuitting=true, run teardown, proceed.
//   - If ≥1 live session → e.preventDefault() + push the guard payload to the renderer.
//     teardownAllSessions is NOT called here (deferred to quitConfirm).
//
// the guard WRAPS teardown — a cancelled quit tears down NOTHING (FROZEN #1).
//
// ONE combined handler (NOT two listeners — a second `before-quit` listener that teardowns
// independently would kill PTYs even on cancel because Electron does NOT stop other
// `before-quit` listeners when one calls e.preventDefault() — FROZEN #1).
//
// B-1/M-2 HARD CONSTRAINT (unchanged from 4.1): teardown stops PTYs EXPLICITLY IN MAIN
// (terminalManager.destroyAll → port.close() THEN pty.kill()) — NEVER via an incidental
// renderer unmount. Order: STOP FIRST (here or in quitConfirm), then any renderer unmount.
//
// port.close() BEFORE pty.kill() (FROZEN #2) is INSIDE terminalManager.destroyAll() →
// teardown() — REUSE it, do NOT reimplement. [Source: story 4.2 Task 2; FROZEN #1/#2/#3]
app.on('before-quit', (e) => {
  // Short-circuit: a real quit is already in progress (quitConfirm or nothing-live path set
  // this). Return immediately so teardown is NOT called twice and the quit proceeds normally.
  if (quitGuardState.isQuitting) return

  // The window the hub has attached — needed to push the guard payload to the renderer. No
  // window (or a destroyed one) → no push; the nothing-live path still runs teardown cleanly
  // (the guard is a renderer-only concern).
  const win = hub?.window() ?? null

  const showed = handleBeforeQuit(quitGuardState, {
    teardownAllSessions,
    teardownDeps: {
      // First (teardownAllSessions' order): sends in flight settle, a running save call is
      // killed.
      quitExtractor,
      // Past sessions (D-3) — the nothing-live quit archives too (a bound session the guard's
      // count did not see still gets its record). Runs only when this quit goes ahead.
      archiveLiveSessions: () => archiveLiveSessions(),
      terminalManager,
      // The hub owns what is known per terminal now (spec 2026-11-25 §2).
      clearTerminalOwners: () => hub?.clearTerminals()
    },
    computeLiveLaunchedSessions,
    computeDeps: {
      reducers: hubReducers(hub),
      isLaunched: (id) => launchedSet.has(id)
    },
    // The guard modal is only useful if the operator can SEE it. A title-bar close MINIMIZES
    // this app (the `close` handler above), so the usual route to the tray Quit leaves the
    // window down — and the pushed modal was landing in a window nobody was looking at, making
    // Quit look like a no-op. Restore + show + focus before the push.
    //
    // This is the ONE operator-initiated exception to no-self-raise (Epic-4 DECISION #2 /
    // FROZEN #4): the rule bans raising on session ATTENTION, and nothing here reacts to a
    // session. It answers the operator's own Quit click. Do NOT copy this to a delta path.
    //
    // never-crash: a raise failure must not cost the operator the guard, so the push proceeds
    // regardless. Log a code ONLY (no window/session values).
    raiseWindow: () => {
      if (win === null || win.isDestroyed()) return
      try {
        win.raise()
      } catch {
        console.warn('[c9watch][quit] code=quit_guard_raise_failed')
      }
    },
    pushGuard: (payload: QuitGuardPayload) => {
      if (win === null || win.isDestroyed()) return
      // Validate AT SOURCE before send: main→renderer delta must be well-formed (zod-boundaries.md).
      const r = QuitGuardPayloadSchema.safeParse(payload)
      if (!r.success) {
        const issue = r.error.issues[0]
        // never-log-the-value: PATH + CODE only — QuitGuardPayload carries sessionName data.
        console.error(
          `[c9watch][quit] dropped quit:guard-show path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
        )
        return
      }
      win.send(CH.quitGuardShow, r.data)
    },
    proceedQuit: () => app.quit()
  })

  // If the guard was shown (≥1 live session), prevent the quit and await the operator's decision.
  if (showed) {
    e.preventDefault()
  }
})

// Programmatic API — close the listener when the quit is REAL, so the open SSE streams end with
// the app instead of being cut by the process going away. Memory's database closes here too.
//
// `will-quit`, NOT `before-quit`: before-quit has THREE exits — nothing-live (proceeds), the
// re-entrant call the Quit-guard's confirm makes (short-circuits at the top), and CANCEL (the
// operator stays in the app, and a cancelled quit must change nothing — FROZEN #1). Electron emits
// `will-quit` only once the quit is actually going ahead, which is exactly the condition, in one
// place, with no duplication. `stop()` is idempotent and never throws (a `close` that throws is
// contained and logged by code).
app.on('will-quit', () => {
  apiLifecycle?.stop()
  remote?.stop()
  // Memory — close the WAL database cleanly. Null first, so a late invoke answers
  // `memory_unavailable` instead of touching a closed file; `close` never throws.
  const closing = memory
  memory = null
  closing?.close()
})

// Quit when all windows are closed, except on macOS.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
