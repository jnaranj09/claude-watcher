/// <reference types="vite/client" />

// Story 1.4 — the renderer-side `Window` augment for the preload bridges. The web
// build program ALSO sees the preload's own augment (it includes src/preload/*.d.ts);
// the `tsconfig.test.json` program does NOT, so we declare it here too (this env.d.ts
// is included by both programs). TypeScript MERGES identical interface augments, so the
// two declarations co-exist as long as the member types match. The types are sourced
// from the shared contract (which the renderer may import), not from src/preload
// (which the sandboxed renderer must never reach into).
import type {
  WatchEventsPayload,
  WatchStatus,
  WatchSnapshotPayload,
  AttentionActivatePayload,
  AttentionReminderPayload,
  Settings,
  SettingsPatch,
  TerminalExitEvent,
  TerminalSizeOwnerEvent,
  SessionPickDirectoryResult,
  SessionPickDirectoryRequest,
  SessionLaunchResult,
  SessionLaunchFromTemplateRequest,
  LaunchCorrelatedEvent,
  LaunchRequestedEvent,
  LaunchTerminalGoneEvent,
  ApiTokenResult,
  PtyExitEvent,
  SmokeConfig,
  SmokeReport,
  QuitGuardPayload,
  Template,
  TemplateSaveRequest,
  TemplatesSaveResult,
  Shortcut,
  ShortcutSaveRequest,
  ShortcutsSaveResult,
  WorkspaceSaveRequest,
  WorkspacesListResult,
  WorkspacesSaveResult,
  Tag,
  TagSaveRequest,
  TagsSaveResult,
  RuleSaveRequest,
  RulesListResult,
  RulesSaveResult,
  GoalSaveRequest,
  GoalsView,
  GoalsSaveGoalResult,
  GoalsSaveTaskResult,
  GoalsStartRequest,
  GoalsStartResult,
  GoalsDecideResult,
  ProposalDecideRequest,
  TaskSaveRequest,
  TaskStatus,
  MemoryActivity,
  MemoryCommandsResult,
  MemoryCreateRequest,
  MemoryEditRequest,
  MemoryGetResult,
  MemoryItem,
  MemoryListRequest,
  MemoryListResult,
  MemoryState,
  PastSession,
  PastSessionOpenResult,
  ThemeSummary,
  ThemeBundle,
  ThemeApplyResult,
  ServerHealth,
  RemoteState,
  RemotePairStartResult,
  StorageHealth,
  ShellOpenResult,
  SessionSetupState,
  FileHistoryListResult,
  FileHistoryDiffResult,
  FileHistoryRestoreResult
} from '../../shared/ipc/contract'

declare global {
  interface Window {
    // Story 0.1 — the single-PTY smoke bridge (SmokeCockpit). The test program does not see the
    // preload's own augment, so it is dual-declared here (sourced from the shared contract, never
    // from src/preload). Story 3.2 pulled App/SmokeCockpit into the test program (App.launch.test
    // imports App), so this declaration is now required for tsconfig.test too.
    pty: {
      start(): void
      input(data: string): void
      resize(cols: number, rows: number): void
      onData(cb: (data: string) => void): () => void
      onExit(cb: (info: PtyExitEvent) => void): () => void
      smokeConfig(): Promise<SmokeConfig>
      smokeReport(report: SmokeReport): void
    }
    // Mirrors src/preload/index.ts `watchApi` — the watch subscription bridges.
    watch: {
      onEvents(cb: (payload: WatchEventsPayload) => void): () => void
      // Story 5.3/6.4 — the watch:status subscription (the engine-started cold-load signal).
      onStatus(cb: (status: WatchStatus) => void): () => void
      // Reload recovery (spec 2026-11-25 §1) — the board and live terminals on every page load.
      onWatchSnapshot(cb: (snapshot: WatchSnapshotPayload) => void): () => void
    }
    // Story 2.2 (FR-9) — mirrors src/preload/index.ts `attentionApi`. The in-app
    // open-the-session subscription (the operator clicked a notification).
    attention: {
      onActivate(cb: (payload: AttentionActivatePayload) => void): () => void
      // Attention reminders — mirrors src/preload/index.ts `attentionApi.onReminder`.
      onReminder(cb: (payload: AttentionReminderPayload) => void): () => void
      // UX-13 — mirrors src/preload/index.ts `attentionApi.reportFocusedTerminal`.
      reportFocusedTerminal(terminalId: string | null): void
    }
    // Story 2.4 — mirrors src/preload/index.ts `settingsApi`. The renderer reads/writes
    // settings ONLY through this typed bridge (never electron-store directly — F4). MAIN
    // owns the persisted authority; get/set are typed invokes over CH.settingsGet/Set.
    settings: {
      get(): Promise<Settings>
      set(patch: SettingsPatch): Promise<Settings>
    }
    // Story 3.1 (FR-10) — mirrors src/preload/index.ts `terminalApi`. The renderer reaches
    // the PTY ONLY through this typed bridge + the transferred MessagePort — never
    // ipcRenderer/Node directly (F4). Lifecycle/control rides typed IPC; the byte path rides
    // the MessagePort delivered via the main-world-port pattern (story 5.1 fix: no callback arg).
    // Story 5.1: `open` no longer takes a callback. The preload forwards the real port via
    // `window.postMessage(TERMINAL_PORT_TAG, '*', [port])`; the renderer pairs it via a `window`
    // `'message'` listener keyed on TERMINAL_PORT_TAG + terminalId. Story 5.4: `open` takes a
    // per-open `openToken` (echoed by main) so the listener pairs THIS port to THIS open, never the
    // stale port from a prior open of the same terminalId (StrictMode double-mount / Reopen).
    // Story 5.6: `stop` gains an optional `openToken`; when provided, a stale StrictMode cleanup-stop
    // (token mismatch) is a no-op in main — the PTY stays alive, wired to the new mount's port.
    terminal: {
      open(terminalId: string, openToken: string): () => void
      resize(terminalId: string, cols: number, rows: number): Promise<void>
      stop(terminalId: string, openToken?: string): Promise<void>
      onExit(cb: (info: TerminalExitEvent) => void): () => void
      onSizeOwner(cb: (event: TerminalSizeOwnerEvent) => void): () => void
    }
    // Card shell pane — mirrors src/preload/index.ts `shellApi`. Main resolves the folder from its
    // own launch recipe; the renderer sends only the parent's terminal id.
    shell: {
      open(parentTerminalId: string): Promise<ShellOpenResult>
    }
    // Story 3.2 (FR-11) — mirrors src/preload/index.ts `launchApi`. The renderer triggers the
    // native picker + the raw `claude` launch ONLY through this typed bridge (never a dialog or
    // ipcRenderer directly — F2/F8). Both are typed invokes over CH.sessionPickDirectory/Launch.
    launch: {
      // R26 — `req` names the workspace whose default folder the picker opens at (never a path).
      pickDirectory(req?: SessionPickDirectoryRequest): Promise<SessionPickDirectoryResult>
      // Session-naming: `name` is the operator-typed label from the create-time prompt.
      launch(cwd: string, name: string): Promise<SessionLaunchResult>
      // Session-naming A2 — retitle an EXISTING session by its stable session id. Rejects on an
      // illegal name (same SessionNameSchema as create); the retitled card arrives as a
      // `session.updated` delta, not as the resolve value.
      rename(id: string, name: string): Promise<void>
      // Workspaces (Task 12) — move an existing card to another workspace by its stable session
      // id. Resolves void; the moved card arrives as a normal `session.updated` delta, not as
      // the resolve value (mirrors `rename` above — never optimistic).
      setWorkspace(sessionId: string, workspaceId: string): Promise<void>
      // Tags — turn ONE tag on or off on a card by its stable session id. Resolves with the
      // card's tags after the write; the tagged card arrives as a `session.updated` delta first.
      setTag(id: string, tagId: string, on: boolean): Promise<{ tagIds: string[] }>
      // Deterministic-attention (Task 6) — report "the operator is viewing this session" (active
      // rail tab, focused window). Main demotes ONLY a YourTurn session to idle; questions/
      // permissions are untouched. Rejects on a blank id (parse-and-throw at the main boundary).
      markSeen(id: string): Promise<void>
      // Story 3.4 (FR-16) — the launch CORRELATION push subscription ({ terminalId, sessionId },
      // pushed after a mint and after a `/clear` rebind). Builds the renderer's
      // terminalIdBySessionId.
      onCorrelated(cb: (event: LaunchCorrelatedEvent) => void): () => void
      // Session templates — launch `claude` from a saved template by its stable id. Main
      // resolves the template's flags from its own validated store; the renderer sends only
      // the templateId, the operator-typed name and the prompt choice (run with values, or skip).
      launchFromTemplate(req: SessionLaunchFromTemplateRequest): Promise<SessionLaunchResult>
      // Programmatic API — the `launch:requested` push subscription ({ terminalId, label,
      // workspaceId }). Main registered the recipe; the renderer opens the terminal for the
      // API-created card exactly as a UI launch does. Returns an unsubscribe fn.
      onLaunchRequested(cb: (event: LaunchRequestedEvent) => void): () => void
      // A session terminal stopped by a caller that is not this window (a phone Archive or Delete,
      // `CH.launchTerminalGone`): drop its entry. Returns an unsubscribe fn.
      onTerminalGone(cb: (event: LaunchTerminalGoneEvent) => void): () => void
      // Past sessions (D-3) — archive this terminal's session (stop + record + remove the card;
      // no confirmation). Resolves void; the card leaves as a normal `session.removed` delta.
      archiveSession(terminalId: string): Promise<void>
      // Past sessions (D-3/D-4) — delete: stop the pty, remove any record, remove the card, after
      // the Delete confirm. `sessionId` is only a hint: null before the renderer correlated the pane
      // and once its card is gone — main finds an exited pane's record itself (its last bound id).
      deleteSession(terminalId: string, sessionId: string | null): Promise<void>
    }
    // Session templates — mirrors src/preload/index.ts `templatesApi`.
    templates: {
      list(): Promise<Template[]>
      save(req: TemplateSaveRequest): Promise<TemplatesSaveResult>
      remove(id: string): Promise<Template[]>
      setFavorite(id: string, favorite: boolean): Promise<Template[]>
    }
    // Past sessions — mirrors src/preload/index.ts `pastSessionsApi`.
    pastSessions: {
      list(): Promise<PastSession[]>
      forget(id: string): Promise<PastSession[]>
      // One tag on or off on an ended record; resolves with the new list.
      setTag(id: string, tagId: string, on: boolean): Promise<PastSession[]>
      // The past-sessions:changed push (any change to the listed records); returns the unsubscribe.
      onChanged(cb: () => void): () => void
      open(id: string): Promise<PastSessionOpenResult>
      // UX-10 — the dead pane's Resume (main resolves the session id from the terminal).
      resumeTerminal(terminalId: string): Promise<PastSessionOpenResult>
      // Resume by id — a claude session the app did not launch (main reads folder + name).
      resumeById(id: string, workspaceId: string): Promise<PastSessionOpenResult>
    }
    // Phrase shortcuts — mirrors src/preload/index.ts `shortcutsApi`. The renderer reaches the
    // shortcuts store ONLY through this typed bridge (never electron-store, never ipcRenderer).
    shortcuts: {
      list(): Promise<Shortcut[]>
      save(req: ShortcutSaveRequest): Promise<ShortcutsSaveResult>
      remove(id: string): Promise<Shortcut[]>
      setFavorite(id: string, favorite: boolean): Promise<Shortcut[]>
    }
    // Workspaces — mirrors src/preload/index.ts `workspacesApi`. `remove`, not `delete`
    // (reserved word), so the store and the bridge share one verb — same as templatesApi.
    workspaces: {
      list(): Promise<WorkspacesListResult>
      save(req: WorkspaceSaveRequest): Promise<WorkspacesSaveResult>
      remove(id: string): Promise<WorkspacesListResult>
      setActive(id: string): Promise<WorkspacesListResult>
    }
    // Tags — mirrors src/preload/index.ts `tagsApi`.
    tags: {
      list(): Promise<Tag[]>
      save(req: TagSaveRequest): Promise<TagsSaveResult>
      remove(id: string): Promise<Tag[]>
    }
    // Rules — mirrors src/preload/index.ts `rulesApi`.
    rules: {
      list(): Promise<RulesListResult>
      save(req: RuleSaveRequest): Promise<RulesSaveResult>
      remove(id: string): Promise<RulesListResult>
      move(id: string, toIndex: number): Promise<RulesListResult>
    }
    // Goals — mirrors src/preload/index.ts `goalsApi`. MAIN owns goals and tasks and the folder
    // picker; the renderer sends ids and intents, and `onChanged` is main's push.
    goals: {
      list(): Promise<GoalsView>
      saveGoal(req: GoalSaveRequest): Promise<GoalsSaveGoalResult>
      deleteGoal(id: string): Promise<GoalsView>
      pickFolder(goalId: string): Promise<GoalsView>
      setSaveToFile(goalId: string, on: boolean): Promise<GoalsView>
      saveTask(req: TaskSaveRequest): Promise<GoalsSaveTaskResult>
      deleteTask(id: string): Promise<GoalsView>
      setTaskStatus(id: string, status: TaskStatus): Promise<GoalsView>
      linkTask(taskId: string, sessionId: string): Promise<GoalsView>
      unlinkTask(taskId: string, sessionId: string): Promise<GoalsView>
      start(req: GoalsStartRequest): Promise<GoalsStartResult>
      plan(goalId: string): Promise<GoalsStartResult>
      decideProposal(req: ProposalDecideRequest): Promise<GoalsDecideResult>
      onChanged(cb: (view: GoalsView) => void): () => void
    }
    // Memory — mirrors src/preload/index.ts `memoryApi`. MAIN owns the items (one SQLite file) and
    // stamps the writer; `onChanged` is main's empty push, so the renderer lists again.
    // `onExtractResult` is main's push after a save from a session (counts and a name only); the
    // preload holds results until a subscribe, then hands each over once, in order (ruling R39).
    // Each is a plain object the renderer parses itself (`MemoryExtractResultSchema`, R43).
    memory: {
      list(req: MemoryListRequest): Promise<MemoryListResult>
      get(id: string): Promise<MemoryGetResult>
      create(req: MemoryCreateRequest): Promise<MemoryItem>
      edit(req: MemoryEditRequest): Promise<MemoryItem>
      setState(id: string, state: MemoryState): Promise<MemoryItem>
      setPinned(id: string, pinned: boolean): Promise<MemoryItem>
      remove(id: string): Promise<void>
      restore(id: string, versionAt: number): Promise<MemoryItem>
      activity(sessionId: string): Promise<MemoryActivity>
      sessionCount(sessionId: string): Promise<number>
      removeSession(sessionId: string): Promise<number>
      onChanged(cb: () => void): () => void
      commands(req: {
        workspaceId: string
        query: string | null
        offset: number
        limit: number
      }): Promise<MemoryCommandsResult>
      removeCommand(id: string): Promise<void>
      onExtractResult(cb: (raw: object) => void): () => void
    }
    // Story 3.5 (SM-2) — mirrors src/preload/index.ts `telemetryApi`. The renderer signals the
    // acknowledge moment ONLY through this typed bridge (never ipcRenderer directly — F4).
    // MAIN computes the wait duration from the tracker's enteredColumnAt; the renderer sends only
    // { sessionId, acknowledgedAt }. UNTRUSTED cross-process input → parse-and-throw in MAIN.
    telemetry: {
      acknowledge(sessionId: string, acknowledgedAt: number): Promise<void>
    }
    // Story 4.2 (FR-14) — mirrors src/preload/index.ts `quitApi`. The renderer initiates quit,
    // confirms, or cancels the quit guard ONLY through this typed bridge (never app.quit() or
    // ipcRenderer directly — sandboxed renderer). Session truth stays MAIN-owned.
    quit: {
      requestQuit(): Promise<void>
      confirm(): Promise<void>
      cancel(): Promise<void>
      onGuardShow(cb: (payload: QuitGuardPayload) => void): () => void
    }
    // Terminal clipboard feature — mirrors src/preload/index.ts `clipboardApi`. The renderer
    // reads/writes the OS clipboard ONLY through this typed bridge — never navigator.clipboard
    // or any direct OS access (sandbox: true; power stays in MAIN via Electron clipboard module).
    // IMAGE paste does NOT ride this bridge: the renderer forwards `\x16` and `claude` reads
    // the OS image itself. This bridge is TEXT-only. [spec-terminal-clipboard.md]
    clipboard: {
      readText(): Promise<string>
      writeText(text: string): Promise<void>
    }
    // Programmatic API — mirrors src/preload/index.ts `apiApi`. MAIN owns the bearer-token file;
    // the Settings panel reads it and regenerates it ONLY through this typed bridge.
    api: {
      getToken(): Promise<ApiTokenResult>
      regenerateToken(): Promise<ApiTokenResult>
    }
    // Custom themes — mirrors src/preload/index.ts `themesApi`. MAIN owns the folder and the
    // composed bundle; the renderer only lists, reloads, opens the folder and subscribes.
    themes: {
      list(): Promise<ThemeSummary[]>
      reload(): Promise<ThemeApplyResult>
      openFolder(): Promise<void>
      onApplied(cb: (bundle: ThemeBundle) => void): () => void
    }
    // External links — mirrors src/preload/index.ts `linksApi`. MAIN gates the scheme and opens
    // the OS default browser; the renderer only hands over the URL. File paths: main resolves them
    // against the terminal's own folder and checks they exist.
    links: {
      openExternal(url: string): Promise<void>
      checkPaths(terminalId: string, candidates: string[]): Promise<number[]>
      openPath(
        terminalId: string,
        text: string
      ): Promise<{ ok: true; how: 'opened' | 'shown' } | { ok: false; code: 'file_not_found' }>
    }
    // Server health — mirrors src/preload/index.ts `serverHealthApi`. MAIN owns the state (are
    // the hook ingest and the API listening); the renderer only draws it.
    serverHealth: {
      get(): Promise<ServerHealth>
      onChanged(cb: (health: ServerHealth) => void): () => void
    }
    // Storage health — mirrors src/preload/index.ts `storageHealthApi`. MAIN collects the store
    // files it could not read or write; the renderer only draws the notice.
    storageHealth: {
      get(): Promise<StorageHealth>
      onChanged(cb: (health: StorageHealth) => void): () => void
    }
    // The phone remote — mirrors src/preload/index.ts `remoteApi`. MAIN owns the server, the
    // pairing and the one paired device; the renderer draws the state and sends four requests.
    remote: {
      getState(): Promise<RemoteState>
      onState(cb: (state: RemoteState) => void): () => void
      setEnabled(enabled: boolean): Promise<RemoteState>
      pairStart(): Promise<RemotePairStartResult>
      revoke(): Promise<void>
    }
    // Context — mirrors src/preload/index.ts `contextApi`. MAIN resolves every path from its own
    // records; the renderer sends a session id + file index or a version id.
    context: {
      getSetup(sessionId: string): Promise<SessionSetupState>
      onSetupChanged(cb: (sessionId: string) => void): () => void
      listHistory(sessionId: string, fileIndex: number): Promise<FileHistoryListResult>
      diff(versionId: string): Promise<FileHistoryDiffResult>
      open(sessionId: string, fileIndex: number): Promise<void>
      restore(versionId: string): Promise<FileHistoryRestoreResult>
    }
    // Drive and e2e profiles only: mirrors src/preload/index.ts `driveApi`; undefined in every other profile.
    drive?: {
      fakePhoneView(terminalId: string | null, cols: number, rows: number): Promise<void>
    }
  }
}
