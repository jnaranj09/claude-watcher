import type {
  PtyApi,
  WatchApi,
  AttentionApi,
  SettingsApi,
  TerminalApi,
  ShellApi,
  LaunchApi,
  TemplatesApi,
  PastSessionsApi,
  ShortcutsApi,
  WorkspacesApi,
  TagsApi,
  RulesApi,
  GoalsApi,
  MemoryApi,
  TelemetryApi,
  QuitApi,
  ClipboardApi,
  ApiApi,
  ThemesApi,
  LinksApi,
  ServerHealthApi,
  StorageHealthApi,
  RemoteApi,
  ContextApi,
  DriveApi
} from './index'

declare global {
  interface Window {
    pty: PtyApi
    // Story 1.4 — the watch-events subscription bridge (main→renderer push).
    watch: WatchApi
    // Story 2.2 (FR-9) — the in-app jump-to-card subscription bridge (main→renderer push).
    attention: AttentionApi
    // Story 2.4 — the settings read/write bridge (typed invoke over CH.settingsGet/Set).
    settings: SettingsApi
    // Story 3.1 (FR-10) — the embedded-terminal bridge (lifecycle IPC + MessagePort byte path).
    terminal: TerminalApi
    // Card shell pane — open the plain-shell companion of a launched terminal (CH.shellOpen).
    shell: ShellApi
    // Story 3.2 (FR-11) — the in-app launch bridge (native picker + raw claude launch invokes).
    launch: LaunchApi
    // Session templates — the templates CRUD bridge (list/save/remove/setFavorite via CH.templates*).
    templates: TemplatesApi
    // Past sessions — the history bridge (list/forget/setTag/open via CH.pastSession*, and
    // onChanged for the past-sessions:changed push).
    pastSessions: PastSessionsApi
    // Phrase shortcuts — the shortcuts CRUD bridge (list/save/remove/setFavorite via CH.shortcuts*).
    shortcuts: ShortcutsApi
    // Workspaces — the workspaces CRUD bridge (list/save/remove/setActive via CH.workspaces*).
    workspaces: WorkspacesApi
    // Tags — the tag catalog CRUD bridge (list/save/remove via CH.tags*).
    tags: TagsApi
    // Rules — the rule list bridge (list/save/remove/move via CH.rules*).
    rules: RulesApi
    // Goals — the goals and tasks bridge (CRUD, folder, status, links, start sessions, plan with
    // Claude and decide its proposal via CH.goals*; onChanged push).
    goals: GoalsApi
    // Memory — the memory items bridge (list/get/create/edit/setState/setPinned/remove/restore/
    // activity/sessionCount/removeSession/commands/removeCommand via CH.memory*; onChanged and
    // onExtractResult pushes).
    memory: MemoryApi
    // Story 3.5 (SM-2) — the telemetry bridge: acknowledge → main signal (wait duration computed in MAIN).
    telemetry: TelemetryApi
    // Story 4.2 (FR-14) — the quit-guard bridge (requestQuit / confirm / cancel / onGuardShow).
    quit: QuitApi
    // Terminal clipboard feature — OS clipboard text bridge (read-text / write-text via MAIN).
    // Power stays in MAIN (Electron clipboard module; renderer never touches OS clipboard directly).
    clipboard: ClipboardApi
    // Programmatic API — the bearer-token bridge (getToken / regenerateToken via CH.apiToken*).
    api: ApiApi
    // Custom themes — the theme bridge (list / reload / openFolder / onApplied via CH.theme*).
    themes: ThemesApi
    // External links and file paths — openExternal (CH.linkOpenExternal), checkPaths (CH.pathCheck)
    // and openPath (CH.pathOpen); main resolves a path against the terminal's folder.
    links: LinksApi
    // Server health — the hook/API listener state (get / onChanged via CH.serverHealth*).
    serverHealth: ServerHealthApi
    // Storage health — unreadable / unwritable store files (get / onChanged via CH.storageHealth*).
    storageHealth: StorageHealthApi
    // The phone remote — Settings → Phone (state / onState / setEnabled / pairStart / revoke via CH.remote*).
    remote: RemoteApi
    // Context — a session's loaded setup and its file history (CH.sessionSetup* / CH.fileHistory*).
    context: ContextApi
    // Drive and e2e profiles only (`window.drive` is undefined in every other profile): a fake phone view of a
    // terminal (CH.driveFakePhoneView).
    drive?: DriveApi
  }
}
