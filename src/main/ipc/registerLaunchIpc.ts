import { BrowserWindow, dialog } from 'electron'
import { accessSync, constants as fsConstants } from 'fs'
import { statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFile, execFileSync } from 'node:child_process'
import * as os from 'os'
import { CH } from '../../shared/ipc/contract'
import type { PastSessionOpenResult, ShellOpenResult } from '../../shared/ipc/contract'
import {
  resolveClaudeBin,
  prependToPath,
  loginShellRun,
  shellQuote,
  type ClaudeBinResolution
} from '../pty/claudeBin'
import { ShellOpenSchema } from '../../shared/schemas/terminal'
import {
  SessionLaunchSchema,
  SessionRenameSchema,
  SessionSeenSchema,
  SessionArchiveSchema,
  SessionDeleteSchema
} from '../../shared/schemas/launch'
import type { ClaudeAutoMemory } from '../../shared/schemas/settings'
import type { WorkspacesStore } from '../persistence/workspaces'
import { parseSessionWorkspaceMove, pickDirectoryDefaultPath } from '../persistence/workspacesIpc'
import type { TemplatesStore } from '../persistence/templates'
import type { ShortcutsStore } from '../persistence/shortcuts'
import type { PastSessionsStore } from '../persistence/pastSessions'
import type { TagsStore } from '../persistence/tags'
import { launchFromTemplateRequest } from './launchFromTemplateIpc'
import type { LaunchRequest } from '../pty/launchSession'
// Story 3.2 (FR-11) — the in-app LAUNCH flow built ON TOP of the Story-3.1 terminal: the raw
// `claude` launch service (reuses the terminal manager + ptyFactory) + the per-run launched-set it
// fills at each mint. The picked dir + launch request
// are UNTRUSTED cross-process input → Zod parse-and-throw at the boundary (never log the path).
import { createLaunchService, type LaunchService } from '../pty/launchSession'
// Action feedback (spec 2026-09-29 §2.4) — an in-app launch refusal is a CODE the renderer maps to
// copy (`claude_version`, `folder_missing`); main shows no native box for it.
import { requireClaudeVersion, runInAppLaunch } from '../pty/inAppLaunch'
import { createShellCompanionRegistry, type ShellCompanionRegistry } from '../pty/shellCompanion'
import type { LaunchedSet } from '../pty/launchedSet'
// Past sessions (D-1) — the extracted "can this record be reopened?" decision
// (unit-tested in pastSessionOpen.test.ts, mirroring the launchMint/launchRemoval extraction).
import {
  openPastSession,
  resumeTerminalSession,
  type PastSessionOpenDeps,
  type PastSessionOpenOutcome
} from '../pty/pastSessionOpen'
import type { RunningElsewhereCheck } from '../pty/runningElsewhere'
import type { HasTranscript } from '../pty/claudeTranscript'
import type { ReadTranscriptInfo } from '../pty/claudeTranscriptInfo'
import { handlePastSessionImport } from '../pty/pastSessionImport'
import type { TerminalManager } from '../pty/terminalManager'
import { buildPtyEnv } from '../pty/ptyEnv'
// ZERO FOOTPRINT: the hook block is handed to claude as `--settings <file>` from the app's
// OWN data dir. The app writes NOTHING into the operator's projects — no
// `.claude/settings.local.json`, no `~/.claude/settings.json` — and the hooks scope to
// exactly the sessions it spawns. (This replaced the retired registerHooks merger.)
import { hookSettingsPathIfListening, type HookSettingsFiles } from '../hooks/hookSettingsFile'
import type { HookChannel } from '../hooks/hookChannel'
import type { ServerHealthState } from '../serverHealth'
import type { ModSkipReason } from '../../shared/schemas/contextIpc'
import type { ClaudeVersion } from '../../shared/launch/claudeVersion'
import type { SessionHub } from '../hub/sessionHub'
import {
  archiveSession,
  deleteSession,
  markSessionSeen,
  renameSession,
  type SessionServiceDeps
} from '../sessions/sessionService'
import type { GoalLaunch, GoalSpawnExtras } from '../goals/goalLaunch'
import type { MemorySpawnExtras } from '../memory/memoryLaunch'
import type { FilesSpawnExtras } from '../files/filesLaunch'
import type { SessionsSpawnExtras } from '../send/sessionsLaunch'
import {
  launchSpawnFactory,
  type ClaudeSpawnDeps,
  type ClaudeToolchain
} from '../pty/claudeSpawnCommand'
import type { TrustedIpc } from './trustedIpc'
import { handleSessionTag } from './tagToggleIpc'

/** claude resolved on disk the way every spawn does it (a launch, the version probe, a memory
 *  save call), from `env`'s PATH and `CLAUDE_WATCHER_CLAUDE_BIN`. Never throws. */
export function resolveClaudeOnDisk(
  env: Readonly<Record<string, string | undefined>>
): ClaudeBinResolution {
  return resolveClaudeBin({
    isExecutable: (p) => {
      try {
        accessSync(p, fsConstants.X_OK)
        return true
      } catch {
        return false // missing / not executable / unreadable dir — never throws out
      }
    },
    path: env.PATH,
    home: os.homedir(),
    override: env.CLAUDE_WATCHER_CLAUDE_BIN
  })
}

// Claude version gate — read the installed version the SAME way the spawn resolves it.
//
// The spawn runs `$SHELL -l -c "<claude> ..."` (through `loginShellRun`, like this probe), and `resolveClaudeBin` may legitimately hand
// back a bare `claude` that only resolves on the login shell's PATH. Probing through anything
// else would report "missing" for an install that works fine, so the probe uses the same shell.
//
// CACHING: only an `ok` verdict is cached for good. A blocked or unreadable result is re-probed on
// the next IN-APP launch, so upgrading claude un-blocks the app WITHOUT restarting it; an API
// create reuses it for 30 s (R25 — see createClaudeVersionGate). The probe costs ~67ms on this
// machine — cheap enough per launch, but not worth paying once it has passed.
//
// NEVER-LOG-THE-VALUE: the resolved command is never logged, only a `code=`.
export function readClaudeVersionRaw(shell: string): string | null {
  try {
    const claude = resolveClaudeOnDisk(process.env)
    const run = loginShellRun(shell, `${shellQuote(claude.command)} --version`)
    return execFileSync(shell, run.args, {
      env: { ...process.env, ...run.env },
      encoding: 'utf8',
      timeout: 10_000,
      stdio: ['ignore', 'pipe', 'ignore']
    })
  } catch {
    // Missing binary, non-zero exit, timeout — all "unknown", which ALLOWS the launch.
    console.warn('[c9watch][version] code=claude_version_unreadable')
    return null
  }
}

/** The same probe without blocking main (`execFile`): the scripted send's version refresh runs it
 *  while sends and ptys keep going (`send/sendWiring.ts`). Never rejects: a failure is null, with
 *  the same `code=` as the blocking read. */
export function readClaudeVersionRawAsync(shell: string): Promise<string | null> {
  return new Promise((resolve) => {
    const unreadable = (): void => {
      console.warn('[c9watch][version] code=claude_version_unreadable')
      resolve(null)
    }
    try {
      const claude = resolveClaudeOnDisk(process.env)
      const run = loginShellRun(shell, `${shellQuote(claude.command)} --version`)
      execFile(
        shell,
        run.args,
        { env: { ...process.env, ...run.env }, encoding: 'utf8', timeout: 10_000 },
        (err, stdout) => (err === null ? resolve(stdout) : unreadable())
      )
    } catch {
      unreadable()
    }
  })
}

/** UX-11 — the launch preflight's folder check. Never throws; never logs the path. */
export function isExistingDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false // missing / unreadable / unmounted
  }
}

/** What the launch IPC reads from the app. Maps and the version gate are owned by index.ts;
 *  values it assigns after app-ready are GETTERS, read at call time. */
export interface LaunchIpcDeps {
  ipc: TrustedIpc
  /** The default spawn shell (`$SHELL`). */
  shell: string
  serverHealth: ServerHealthState
  /** The session hub; null in smoke mode (no session engine there). */
  getHub: () => SessionHub | null
  launchedSet: LaunchedSet
  runningElsewhere: RunningElsewhereCheck
  hasTranscript: HasTranscript
  /** Resume by id — folder + title from claude's transcript (fails closed). */
  readTranscriptInfo: ReadTranscriptInfo
  claudeVersionAllowsLaunch: () => boolean
  /** The app's hook channel (`hooks/hookChannel.ts`): one token per spawn for its hook URL and the
   *  bridge mod's report URL. */
  hookChannel: HookChannel
  /** The per-session `--settings` files (`hooks/hookSettingsFile.ts`). */
  hookSettingsFiles: HookSettingsFiles
  /** The bridge mod (spec 2026-10-18 §1.1): read at spawn time. */
  bridgeMod: {
    installedDir: () => string | null
    claudeVersion: () => ClaudeVersion | null
    hookPort: number
    /** The spawn went without the mod; Context says why. */
    onSkip: (sessionId: string, reason: ModSkipReason) => void
  }
  /** Goals: a planner spawn records the goal it plans (`GoalsStore.notePlanner`). Never throws. */
  notePlanner: (sessionId: string, goalId: string) => void
  /** Goals: a Reopen carries the memory goal and planner record to the new id
   *  (`GoalsStore.carrySessionGoal`). Never throws. */
  carrySessionGoal: (previousId: string, newId: string) => void
  /** Goals: what one spawn of `sessionId` adds (its tasks' prompt block, and the goals MCP config for
   *  every non-planner session, and `mark_task_done` as the only pre-allowed tool). Read at spawn time; links the tasks to the minted id
   *  (goals/goalLaunch.ts). `previousSessionId` = the id the
   *  terminal's last spawn minted, null on its first. */
  goalSpawnExtras: (
    sessionId: string,
    goalLaunch: GoalLaunch | null,
    resume: boolean,
    previousSessionId: string | null
  ) => GoalSpawnExtras
  /** Memory: what one spawn of `sessionId` adds (the index for its folder, without the tasks the
   *  goal block lists; the memory server's config and tools, and its env flag), or nothing
   *  (memory/memoryLaunch.ts). Read at spawn time; `previousSessionId` as for goals. */
  memorySpawnExtras: (
    sessionId: string,
    launch: {
      cwd: string
      workspaceId: string
      excludeTaskIds: readonly string[]
      resume: boolean
    },
    previousSessionId: string | null
  ) => MemorySpawnExtras
  /** Files: what one spawn of `sessionId` adds (the uploads folder, as an extra folder, while the phone
   *  remote feature is on; the files server's config and `send_to_phone` while the hook listener
   *  is ours too), or nothing (files/filesLaunch.ts). Read at spawn time; `previousSessionId` as
   *  for goals. Absent: no files part. */
  filesSpawnExtras?: (sessionId: string, previousSessionId: string | null) => FilesSpawnExtras
  /** Scripted sessions: the sessions server's config and `send_to_session` for a spawn whose
   *  launch can send (`canSend`, read off the durable override on every spawn, R12) while the hook
   *  listener is ours, else the null pair (send/sessionsLaunch.ts). `previousSessionId` as for
   *  goals. Absent: no sessions part. */
  sessionsSpawnExtras?: (
    sessionId: string,
    previousSessionId: string | null,
    canSend: boolean
  ) => SessionsSpawnExtras
  /** Memory: a resume spawn of `sessionId` into `workspaceId` (`Extractor.resumed`: a session
   *  with no save row starts its save at the transcript's current end). Never throws. */
  memoryResumed: (sessionId: string, workspaceId: string) => void
  /** The workspace a launch that names none lands in (main's active one, read at spawn). */
  activeWorkspaceId: () => string
  /** `settings.claudeAutoMemory`, read at spawn: claude's own auto memory off, on, or left to
   *  claude's settings (pty/spawnExtras.ts). */
  claudeAutoMemory: () => ClaudeAutoMemory
  isSessionLive: (sessionId: string) => boolean
  getTerminalManager: () => TerminalManager | null
  getPastSessionsStore: () => PastSessionsStore | null
  getTagsStore: () => TagsStore | null
  requireWorkspacesStore: () => WorkspacesStore
  requireTemplatesStore: () => TemplatesStore
  requireShortcutsStore: () => ShortcutsStore
  requirePastSessionsStore: () => PastSessionsStore
  requireTagsStore: () => TagsStore
}

/** The app-global services the launch IPC builds; index.ts keeps the references. */
export interface LaunchIpc {
  launchService: LaunchService
  shellCompanions: ShellCompanionRegistry | null
  /** The Past session Open of the phone and the local API (`past.open` on both): the desktop's
   *  Open decision with the SAME seams `CH.pastSessionOpen` binds (`pastSessionOpenDeps`), so they
   *  cannot drift. No version gate here: `openPastSessionForCaller` (`api/pastSessions.ts`) gates
   *  first. */
  openPast(id: string): PastSessionOpenOutcome
}

// Story 3.2 (FR-11) — register the launch IPC ONCE (mirrors registerTerminalIpc / registerPtyIpc;
// Review-F1 single-registration). Constructs the app-global launch service (reusing the terminal
// manager + the launched-set + the production /proc readers). Channels are CH.* consts only.
// Cross-process args are UNTRUSTED → parse-and-throw at the boundary (zod-boundaries.md IPC-arg
// row); NEVER log the picked path value (it leaks the operator's filesystem layout).
export function registerLaunchIpc(deps: LaunchIpcDeps): LaunchIpc {
  const {
    ipc,
    shell: SHELL,
    serverHealth,
    getHub,
    launchedSet,
    runningElsewhere,
    hasTranscript,
    readTranscriptInfo,
    claudeVersionAllowsLaunch,
    hookChannel,
    hookSettingsFiles,
    bridgeMod,
    notePlanner,
    carrySessionGoal,
    goalSpawnExtras,
    memorySpawnExtras,
    memoryResumed,
    activeWorkspaceId,
    claudeAutoMemory,
    isSessionLive,
    getTerminalManager,
    getPastSessionsStore,
    getTagsStore,
    requireWorkspacesStore,
    requireTemplatesStore,
    requireShortcutsStore,
    requirePastSessionsStore,
    requireTagsStore
  } = deps

  /** The in-app launch seams: the interactive gate (re-probes a refusal) and a code-only log. */
  const IN_APP_LAUNCH_DEPS = {
    allowsLaunch: claudeVersionAllowsLaunch,
    log: (message: string): void => console.warn(message)
  }

  // Story 3.2 (FR-11) — the RAW `claude` spawn config (F3, FROZEN DECISION).
  //
  // STORY 5.5 UPDATE: the descendant-walk rationale below NO LONGER constrains the spawn — the
  // correlation now matches by SUBTREE ANCESTRY off the PTY leader (pidCorrelation.ts
  // `isAncestorOf`), which works whatever the spawn shape (in practice `bash -l -c claude` execs
  // the claude ELF, so the PTY leader IS claude and the tracked session is a deep `npm exec
  // claude` descendant — both are under the leader). We KEEP `$SHELL -l -c claude` purely for the
  // LOGIN-SHELL PATH/rc benefit (the second bullet below); the "claude must stay a child"
  // reasoning is now moot.
  //
  // FROZEN DECISION (F3 fork resolved with live evidence): we spawn `claude` via a LOGIN SHELL
  // that runs claude AS A CHILD — `$SHELL -l -c 'claude'` — NOT the direct spawn and NOT
  // `exec claude`. Rationale grounded in the Story-0.4 LIVE evidence (oq-6 finding §E3): the
  // then-validated correlation walk (an immediate-child walk, since deleted) resolved claude as a
  // CHILD of the node-pty shell leader (the proven live ancestry `claude(664817) → bash(189223)`).
  //   - A DIRECT spawn (`file: 'claude'`) would make claude the PTY LEADER (term.pid == claude), so
  //     that walk found NO claude CHILD and never resolved (it only inspected children). It
  //     would also break on a minimal KDE-launched-app PATH where bare `claude` is not
  //     resolvable.
  //   - `exec claude` REPLACES the shell with claude (same defeat: claude becomes the leader).
  //   - The LOGIN SHELL (`-l`) resolves PATH/rc reliably (KDE app env can have a minimal PATH), and
  //     running `claude` (no exec) keeps it a CHILD — EXACTLY the shape the validated walk
  //     expected, keeping the layer thin (one shell, then claude). AR-7 "raw / minimal shell
  //     layering" is honored: a single login shell whose only job is to launch claude.
  // The env is the sanitized buildPtyEnv() (drops undefined keys + strips the smoke and e2e vars).
  // [Source: F3; AR-7; oq-6-pid-correlation-finding.md §E3 (claude → bash child ancestry, walk
  // validated)]
  //
  // STORY 6.2 UPDATE: now a FACTORY over the freshly-minted session id. The launch service calls
  // it once per ACTUAL pty spawn so the composed command pins claude to the app-minted identity:
  // `$SHELL -l -c "claude --session-id '<uuid>'"`. The uuid is single-quoted for the shell (it is
  // a crypto randomUUID — hex + dashes — so quoting is belt-and-suspenders, but the command string
  // passes through a shell and MUST NOT rely on that). The `$SHELL -l -c` wrapper is unchanged
  // (the login-shell PATH/rc benefit). The env is computed per spawn (fresh buildPtyEnv).
  //
  // CACHYOS/ARCH + KDE FIX: the "login-shell PATH/rc benefit" claimed above does NOT hold on
  // Arch. A KDE-menu-launched app inherits the graphical-session PATH (no `~/.local/bin`), and
  // `bash -l -c` sources `~/.bash_profile` → `~/.bashrc`, whose stock Arch first line is
  // `[[ $- != *i* ]] && return` — `-c` is non-interactive, so it returns BEFORE the
  // `export PATH="$HOME/.local/bin:$PATH"` below it. Bare `claude` was therefore not found,
  // bash exited 127, the pty died instantly, and the board showed "Terminal exited." with no
  // reason. (It worked under `npm run dev` only because that inherits an INTERACTIVE PATH.)
  // So main resolves the binary to an ABSOLUTE path itself (claudeBin.ts) instead of trusting
  // the shell, and prepends its directory to the child PATH so claude's own subprocesses get
  // the same lookup the operator has in a terminal. The `$SHELL -l -c` wrapper is UNCHANGED —
  // it is load-bearing for pid correlation (claude must be a CHILD of the pty leader, F3).
  //
  // SECURITY AUDIT UPDATE: the wrapper is built by `loginShellRun` (claudeBin.ts). A POSIX login
  // shell still reads the composed command; a non-POSIX one (fish) reads only a fixed
  // `exec /bin/sh -c "$CLAUDE_WATCHER_LAUNCH_CMD"`, so the POSIX quoting is never parsed by it.
  // The toolchain of ONE spawn: a fresh env, claude resolved on disk, claude's folder first in
  // PATH. `rawClaudeSpawn` (below, `launchSpawnFactory` in pty/claudeSpawnCommand.ts) hands it,
  // with every argument the launch service read off the durable override (`canSend` included,
  // R12), to the tested seam that composes the mods, goals, memory, files, sessions and the
  // command.
  function spawnToolchain(): ClaudeToolchain {
    const env = buildPtyEnv()
    const claude = resolveClaudeOnDisk(env)

    // Log the PROVENANCE CODE only — never the resolved path (it leaks the operator's
    // filesystem layout; zod-boundaries.md never-log-the-value). `unresolved` is the code to
    // look for when a launch dies instantly again.
    console.log(`[c9watch][launch] claude_bin source=${claude.source}`)

    const childPath = prependToPath(claude.dir, env.PATH)
    if (childPath !== undefined) env.PATH = childPath
    return { claudeCommand: claude.command, env }
  }

  // Hook delivery — the session's OWN settings file in userData, handed to claude with
  // `--settings`, its URL carrying the session's channel token (`hooks/hookChannel.ts`).
  //
  // ZERO FOOTPRINT: this writes into `app.getPath('userData')`, never into the operator's
  // project. It replaced a merger that wrote the hook block into the launched project's
  // `.claude/settings.local.json`, which left a permanent trace in every directory the app was
  // ever launched in — one a plain `claude` in that folder then kept firing forever.
  //
  // Ordering: resolved at spawn-composition time, which is inside the `claude` spawn itself, so
  // the file is on disk before claude reads it.
  //
  // NEVER-CRASH: a failed write must not fail the launch. The files store swallows its own IO
  // errors and returns null; `hookSettingsPathIfListening` also contains an unexpected throw.
  // Either way the flag is omitted and the session spawns WITHOUT status reporting — degraded,
  // not dead. NEVER-LOG-THE-VALUE: neither the path nor the token is logged, only a `code=`.
  //
  // SEC-6: no `--settings` at all unless THIS process's hook server is bound — a port someone else
  // holds would otherwise receive every prompt of the session. The banner (UX-05) says why.
  function hookSettingsPathForSpawn(
    sessionId: string,
    token: string | null,
    addDirs: readonly string[]
  ): string | null {
    return hookSettingsPathIfListening({
      token,
      listening: () => serverHealth.hookListening(),
      write: (t) => hookSettingsFiles.write(sessionId, t, addDirs),
      written: (ok) => serverHealth.hookSettingsWritten(ok),
      log: (msg) => console.warn(msg)
    })
  }

  const spawnCommandDeps: ClaudeSpawnDeps = {
    shell: SHELL,
    hookListening: () => serverHealth.hookListening(),
    hookChannel,
    hookSettingsFiles,
    bridgeMod,
    notePlanner,
    carrySessionGoal,
    goalSpawnExtras,
    memorySpawnExtras,
    filesSpawnExtras: deps.filesSpawnExtras,
    sessionsSpawnExtras: deps.sessionsSpawnExtras,
    memoryResumed,
    activeWorkspaceId,
    claudeAutoMemory,
    hookSettingsPath: hookSettingsPathForSpawn,
    log: (line) => console.warn(line)
  }
  /** The spawn factory described above: the launch service calls it once per actual pty spawn. */
  const rawClaudeSpawn = launchSpawnFactory(spawnCommandDeps, spawnToolchain)

  // The launch service fills the app-global launched-set at each mint (mintSpawn). A null
  // terminal manager (a race vs app-ready) is guarded at the handler.
  if (getTerminalManager() === null) {
    // Defensive: registerLaunchIpc is called AFTER registerTerminalIpc in the ready block, so
    // this never trips in practice; surface it as a code rather than spawn a half-wired service.
    console.error('[c9watch][launch] code=launch_ipc_before_terminal_manager')
  }
  const launchService = createLaunchService({
    launchedSet,
    // UX-11 — refuse a missing folder before anything is registered (no card, no record).
    isDirectory: isExistingDirectory,
    // Story 6.2 — the spawn FACTORY (not a static config): composes the raw-claude command for
    // each freshly-minted session id at actual-spawn time (mintSpawn).
    spawn: rawClaudeSpawn,
    // R3 — a resume's `-n` is the card's LATEST name: its past-sessions record (live or archived)
    // follows every rename, the recipe's name is frozen at Open.
    resumeName: (sessionId) => getPastSessionsStore()?.get(sessionId)?.name ?? null,
    // Opaque, unique per launch (NOT a session id, NOT a pid — F6). crypto UUID is plenty unique.
    newTerminalId: () => `launch-${randomUUID()}`
  })
  // Card shell pane — the companion registry reads the launch recipe (the folder) and stops
  // companions through the same manager; `isExistingDirectory` is the UX-11 preflight check.
  let shellCompanions: ShellCompanionRegistry | null = null
  const managerForCompanions = getTerminalManager()
  if (managerForCompanions !== null) {
    shellCompanions = createShellCompanionRegistry({
      launch: launchService,
      isDirectory: isExistingDirectory,
      manager: managerForCompanions,
      log: (message) => console.warn(message)
    })
  }

  // THE one way a session spawns (hub.launchAndSpawn, spec 2026-11-25 §2): the in-app launches below
  // and the Past sessions Open, Import and Resume all go through it, so the pty exists (and the card
  // with it) before the renderer's first mount: that mount only attaches a reader.
  function launchAndSpawn(req: LaunchRequest): { terminalId: string; workspaceId: string } {
    const hub = getHub()
    if (hub === null) throw new Error('session hub not initialized')
    return hub.launchAndSpawn(req)
  }

  // session:pick-directory — open the NATIVE KDE directory chooser in MAIN and return the chosen
  // path, or null on cancel (UX-DR23). The renderer NEVER opens a dialog itself. Modal-to-window
  // (pass the owning BrowserWindow) on KDE. This is an invoke (returns the value directly).
  ipc.handle(CH.sessionPickDirectory, async (event, raw: unknown) => {
    // Story 5.4 — TEST-ONLY seam (mirrors the C9_SMOKE env gate): when C9_TEST_PICK_DIR is set,
    // bypass the native KDE dialog (which Playwright cannot drive) and return that path. This
    // exists SOLELY so the launch-path e2e can exercise `+ New session → claude` end-to-end on the
    // built app. Inert in normal use (the env var is never set in production). Never logged.
    const testPickDir = process.env.C9_TEST_PICK_DIR
    if (testPickDir !== undefined && testPickDir !== '') return testPickDir
    const owner = BrowserWindow.fromWebContents(event.sender)
    // Workspaces — open the picker at a workspace's default folder when it has one: the one the
    // Workspaces dialog is editing (R26, by id), else the active one. Read from MAIN's own store
    // (the renderer never sends a path) and NEVER logged. A malformed arg rejects the invoke.
    const defaultPath = pickDirectoryDefaultPath(requireWorkspacesStore(), raw)
    const dialogOptions: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      ...(defaultPath !== null ? { defaultPath } : {})
    }
    // showOpenDialog accepts an optional parent window; pass it so the dialog is modal-to-window.
    const result = owner
      ? await dialog.showOpenDialog(owner, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions)
    // Cancel ⇒ canceled:true (or empty filePaths) ⇒ null ⇒ the renderer no-ops (no launch).
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0] ?? null
  })

  // session:launch — UNTRUSTED cross-process input. Parse-and-throw-typed at THIS boundary (a
  // blank/non-string cwd rejects the invoke). NEVER log the cwd value — the throw IS the signal.
  // On a valid cwd, the launch service registers the raw `claude` spawn recipe and
  // returns the opaque terminalId the renderer's EmbeddedTerminal opens against. The terminal is
  // typeable IMMEDIATELY; the session id is minted when the pty spawns (`mintSpawn`, UX-DR19).
  ipc.handle(CH.sessionLaunch, (_event, raw: unknown) => {
    if (launchService === null) throw new Error('launch service not initialized')
    // Both fields are UNTRUSTED cross-process input. `name` comes back already TRIMMED and
    // length-bounded (SessionNameSchema); a blank/whitespace-only/over-long name rejects the
    // invoke here and NOTHING spawns. Never log either value on the throw path — a cwd leaks
    // the filesystem layout and a name is operator content (zod-boundaries.md).
    const { cwd, name } = SessionLaunchSchema.parse(raw)
    // Version gate + UX-11 folder check, as CODES (`claude_version` / `folder_missing`): the name
    // prompt stays open and maps them to copy (spec 2026-09-29 §2.2/§2.4). An unknown flag would
    // kill the session instantly with an error that looks nothing like "your claude is old", so
    // the gate fails EARLY; unreadable versions are allowed through (claudeVersion.ts).
    // NOTE: nothing is written into `cwd`. Hooks ride `--settings` from the app's own data dir,
    // resolved at spawn-composition time (see hookSettingsPathForSpawn).
    const { terminalId, workspaceId } = runInAppLaunch(IN_APP_LAUNCH_DEPS, () =>
      launchAndSpawn({ cwd, name })
    )
    // Workspaces — report the workspace MAIN stamped on this launch's card so the renderer can
    // register the terminal's workspace before any session delta arrives.
    return { terminalId, workspaceId }
  })

  // session:launch-from-template — resolve the template and plan its prompt FIRST (untrusted arg →
  // main-owned cwd/model/permissionMode and the prompt; throws template_not_found or a plan code),
  // then run the SAME version gate as session:launch before anything spawns
  // (launchFromTemplateRequest, which its main-unit test holds to that order).
  ipc.handle(CH.sessionLaunchFromTemplate, (_event, raw: unknown) => {
    if (launchService === null) throw new Error('launch service not initialized')
    const { terminalId, workspaceId } = launchFromTemplateRequest(raw, {
      templates: requireTemplatesStore(),
      shortcuts: requireShortcutsStore(),
      inApp: IN_APP_LAUNCH_DEPS,
      launchAndSpawn
    })
    // Workspaces — same reasoning as session:launch above.
    return { terminalId, workspaceId }
  })

  // session:rename — UNTRUSTED cross-process input. Parse-and-throw-typed at THIS boundary: a
  // blank id, or a blank/whitespace-only/over-long/control-char name, rejects the invoke and
  // NOTHING is renamed. NEVER log either value on the throw path — the name is operator content
  // (zod-boundaries.md IPC-arg row); the throw IS the signal.
  //
  // Routed to the hub, which holds the one board (session truth outlives the window).
  //
  // An unknown id is NOT an error here: the reducer logs `rename_unknown_id` and emits nothing
  // (a rename racing a stop/exit that already removed the card). Returns void — the retitled card
  // arrives as a normal `session.updated` delta.
  ipc.handle(CH.sessionRename, (_event, raw: unknown) => {
    const { id, name } = SessionRenameSchema.parse(raw)
    renameSession(sessionService, id, name)
  })

  // Past sessions (D-3) — the two explicit exits, and with a pty exit and quit the ONLY ways a
  // session pty ends (`terminal:stop` only detaches a reader). The manager's token-less kill, then
  // the bound card leaves with the REASON. Keyed by terminalId: the renderer holds it from the first
  // frame. The removal goes to the hub's board, which holds the card whether or not a window is up.
  const sessionService: SessionServiceDeps = {
    getHub,
    getTerminalManager,
    getPastSessionsStore,
    getLaunchService: () => launchService,
    getShellCompanions: () => shellCompanions
  }
  // session:archive — UNTRUSTED cross-process input; parse-and-throw at THIS boundary (a blank
  // terminalId rejects the invoke). Explicit "Archive"/Stop from the board: stop the pty, archive
  // the card.
  ipc.handle(CH.sessionArchive, (_event, raw: unknown) => {
    const { terminalId } = SessionArchiveSchema.parse(raw)
    archiveSession(sessionService, terminalId)
  })
  // session:delete — UNTRUSTED cross-process input; parse-and-throw at THIS boundary. Explicit
  // Delete: stop the pty, drop the card AND any history record for it. The decision is
  // `deleteTerminalSession` (launchRemoval.ts, unit-tested): on a pane whose claude already
  // EXITED there is no binding and the renderer's `sessionId` is null (its card is gone), so the
  // record that exit archived is found through the launch override's `lastSessionId`. The
  // renderer's id is only a hint, removed too (idempotent).
  ipc.handle(CH.sessionDelete, (_event, raw: unknown) => {
    const { terminalId, sessionId } = SessionDeleteSchema.parse(raw)
    deleteSession(sessionService, terminalId, sessionId)
  })
  // shell:open — UNTRUSTED arg; parse-and-throw at THIS boundary. Main resolves the folder from its
  // OWN launch recipe (never from the arg) and answers the companion's id. A refusal THROWS its
  // code (`terminal_not_found` / `folder_missing`, the pastSessionOpen precedent); the renderer
  // maps it to copy. The spawn itself rides the renderer's terminal:open for the returned id.
  ipc.handle(CH.shellOpen, (_event, raw: unknown): ShellOpenResult => {
    const { parentTerminalId } = ShellOpenSchema.parse(raw)
    if (shellCompanions === null) throw new Error('terminal manager not initialized')
    const out = shellCompanions.register(parentTerminalId)
    if (!out.ok) throw new Error(out.code)
    return { terminalId: out.terminalId }
  })

  // past-sessions:open — UNTRUSTED arg (parse-and-throw inside openPastSession). The decision is
  // the extracted module; this binds the real seams. A refusal THROWS its code (the templates
  // precedent: `template_not_found`), which the dialog maps to copy. The same version gate as
  // session:launch runs first: `--resume` is no older than the flags the gate already covers.
  // The real seams behind an Open — shared by every Open: the Past sessions dialog's Open (below),
  // its Import (CH.pastSessionImport), the dead pane's Resume (CH.pastSessionResumeTerminal), and the
  // phone's and the local API's `past.open` (through `openPast` in the returned LaunchIpc).
  const pastSessionOpenDeps = (): PastSessionOpenDeps => ({
    get: (id) => requirePastSessionsStore().get(id),
    isDirectory: (path) => {
      try {
        return statSync(path).isDirectory()
      } catch {
        return false // missing / unreadable — never throws, never logs the path
      }
    },
    isLive: isSessionLive,
    hasTranscript,
    runningElsewhere: (id) => runningElsewhere.isRunningElsewhere(id),
    tagExists: (id) => {
      const tagsStore = getTagsStore()
      return tagsStore !== null && tagsStore.get(id) !== null
    },
    launch: (req) => launchAndSpawn(req)
  })

  ipc.handle(CH.pastSessionOpen, (_event, raw: unknown): PastSessionOpenResult => {
    if (launchService === null) throw new Error('launch service not initialized')
    requireClaudeVersion(claudeVersionAllowsLaunch)
    const out = openPastSession(raw, pastSessionOpenDeps())
    if (!out.ok) throw new Error(out.code)
    return { terminalId: out.terminalId, workspaceId: out.workspaceId, name: out.name }
  })

  // past-sessions:import — Resume by id (a claude session the app did not launch). UNTRUSTED arg
  // (parsed inside importPastSession: a bad id is a code, anything else throws). The same version
  // gate and the same Open seams; the folder and the name come from claude's transcript. A
  // refusal THROWS its code; the dialog maps it to copy.
  ipc.handle(CH.pastSessionImport, (_event, raw: unknown): PastSessionOpenResult => {
    if (launchService === null) throw new Error('launch service not initialized')
    return handlePastSessionImport(raw, {
      ...pastSessionOpenDeps(),
      allowsLaunch: claudeVersionAllowsLaunch,
      workspaces: requireWorkspacesStore(),
      readTranscriptInfo
    })
  })

  // past-sessions:resume-terminal (UX-10) — the dead pane's Resume. UNTRUSTED arg (parse-and-throw
  // inside resumeTerminalSession). Only the terminal id crosses: the session id is the launch
  // override's `lastSessionId` (main's own record, moved by /clear), then the same Open checks and
  // the same version gate. A refusal THROWS its code; the pane maps it to copy.
  ipc.handle(CH.pastSessionResumeTerminal, (_event, raw: unknown): PastSessionOpenResult => {
    if (launchService === null) throw new Error('launch service not initialized')
    requireClaudeVersion(claudeVersionAllowsLaunch)
    const service = launchService
    const out = resumeTerminalSession(raw, {
      ...pastSessionOpenDeps(),
      lastSessionIdFor: (terminalId) =>
        service.peekSpawnOverride(terminalId)?.lastSessionId ?? null,
      isTerminalLive: (terminalId) => getTerminalManager()?.has(terminalId) ?? false
    })
    if (!out.ok) throw new Error(out.code)
    return { terminalId: out.terminalId, workspaceId: out.workspaceId, name: out.name }
  })

  // session:set-workspace — UNTRUSTED cross-process input; parse-and-throw at THIS boundary.
  // The WORKSPACE is validated against main's own store: moving a card into a workspace that
  // does not exist would strand it where no view can show it, so that fails closed with a code
  // instead of being applied. An unknown SESSION id is not an error (the reducer logs
  // set_workspace_unknown_id and emits nothing — a move racing a stop that already removed it).
  ipc.handle(CH.sessionSetWorkspace, (_event, raw: unknown) => {
    // Both gates live in persistence/workspacesIpc.ts (unit-testable in node, unlike this file);
    // this only binds the CH.* channel and routes to the hub.
    const { sessionId, workspaceId } = parseSessionWorkspaceMove(requireWorkspacesStore(), raw)
    getHub()?.setWorkspaceLaunched(sessionId, workspaceId)
  })

  // session:tag — UNTRUSTED cross-process input: one tag on a live card. Parse, checks and the
  // write live in tagToggleIpc.ts (unit-testable, unlike this file); this only binds the channel.
  ipc.handle(CH.sessionTag, (_event, raw: unknown) =>
    handleSessionTag(raw, { hub: getHub(), tags: requireTagsStore() })
  )

  // session:seen — UNTRUSTED cross-process input; parse-and-throw at THIS boundary. Routed to the
  // hub's board. The reducer's
  // markSeen guard makes a stale seen harmless — only YourTurn demotes (a held ask is only
  // released, never demoted). Returns void; the
  // demoted card arrives as a normal `session.updated` delta.
  ipc.handle(CH.sessionSeen, (_event, raw: unknown) => {
    const { id } = SessionSeenSchema.parse(raw)
    markSessionSeen(sessionService, id)
  })

  return {
    launchService,
    shellCompanions,
    openPast: (id) => openPastSession({ id }, pastSessionOpenDeps())
  }
}
