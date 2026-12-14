import { contextBridge, ipcRenderer } from 'electron'
// Story 0.2 — channels go through the typed contract, never string literals.
import { CH, TERMINAL_PORT_TAG } from '../shared/ipc/contract'
import type {
  Channel,
  PtyExitEvent,
  SmokeConfig,
  SmokeReport,
  WatchEventsPayload,
  WatchStatus,
  WatchSnapshotPayload,
  AttentionActivatePayload,
  ViewFocusedTerminalPayload,
  AttentionReminderPayload,
  Settings,
  SettingsPatch,
  TerminalExitEvent,
  TerminalSizeOwnerEvent,
  DriveFakePhoneViewRequest,
  SessionPickDirectoryResult,
  SessionPickDirectoryRequest,
  SessionLaunchRequest,
  SessionLaunchResult,
  SessionRenameRequest,
  SessionSetWorkspaceRequest,
  SessionSeenRequest,
  SessionArchiveRequest,
  SessionDeleteRequest,
  LaunchCorrelatedEvent,
  LaunchRequestedEvent,
  LaunchTerminalGoneEvent,
  ApiTokenResult,
  TelemetryAcknowledgeRequest,
  QuitGuardPayload,
  Template,
  TemplateSaveRequest,
  TemplateDeleteRequest,
  TemplateSetFavoriteRequest,
  TemplatesSaveResult,
  SessionLaunchFromTemplateRequest,
  Shortcut,
  ShortcutSaveRequest,
  ShortcutDeleteRequest,
  ShortcutSetFavoriteRequest,
  ShortcutsSaveResult,
  WorkspaceSaveRequest,
  WorkspaceDeleteRequest,
  WorkspaceSetActiveRequest,
  WorkspacesListResult,
  WorkspacesSaveResult,
  Tag,
  TagSaveRequest,
  TagDeleteRequest,
  TagsSaveResult,
  TagToggle,
  RuleSaveRequest,
  RuleDeleteRequest,
  RuleMoveRequest,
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
  PastSessionForgetRequest,
  PastSessionImportRequest,
  PastSessionOpenRequest,
  PastSessionResumeTerminalRequest,
  PastSessionOpenResult,
  ThemeSummary,
  ThemeBundle,
  ThemeApplyResult,
  ServerHealth,
  StorageHealth,
  RemoteState,
  RemotePairStartResult,
  ShellOpenRequest,
  ShellOpenResult,
  SessionSetupState,
  FileHistoryListResult,
  FileHistoryDiffResult,
  FileHistoryRestoreResult
} from '../shared/ipc/contract'

// Story 0.1 minimal typed bridge for the single-PTY smoke.
// contextIsolation stays ON — the renderer gets ONLY these functions, never
// Node or ipcRenderer directly. This is the typed preload seam the architecture
// mandates (never nodeIntegration).
const ptyApi = {
  /** Ask main to spawn the PTY (call once the terminal element is sized). */
  start(): void {
    ipcRenderer.send(CH.ptyStart)
  },
  /** Send keystrokes to the PTY. */
  input(data: string): void {
    ipcRenderer.send(CH.ptyInput, data)
  },
  /** Tell main the new PTY dimensions (renderer computes cols/rows first). */
  resize(cols: number, rows: number): void {
    ipcRenderer.send(CH.ptyResize, { cols, rows })
  },
  /** Subscribe to PTY output bytes. Returns an unsubscribe fn. */
  onData(cb: (data: string) => void): () => void {
    const listener = (_evt: unknown, data: string): void => cb(data)
    ipcRenderer.on(CH.ptyData, listener)
    return () => ipcRenderer.removeListener(CH.ptyData, listener)
  },
  /** Subscribe to PTY exit. Returns an unsubscribe fn. */
  onExit(cb: (info: PtyExitEvent) => void): () => void {
    const listener = (_evt: unknown, info: PtyExitEvent): void => cb(info)
    ipcRenderer.on(CH.ptyExit, listener)
    return () => ipcRenderer.removeListener(CH.ptyExit, listener)
  },
  // --- Story 0.1 smoke harness (AC-3) ---
  /** Get smoke config (enabled flag + main-process ABI versions). */
  smokeConfig(): Promise<SmokeConfig> {
    return ipcRenderer.invoke(CH.smokeConfig)
  },
  /** Post the smoke verdict; main persists it and exits. */
  smokeReport(report: SmokeReport): void {
    ipcRenderer.send(CH.smokeReport, report)
  }
}

export type PtyApi = typeof ptyApi

// Story 1.4 — the watch bridge: a push-only main→renderer subscription for the
// epoch-framed c9watch deltas (`session.updated`/`session.removed`/`attention.raised`).
// The renderer subscribes via `window.watch.onEvents(...)` and NEVER touches
// ipcRenderer directly (contextIsolation stays ON). Mirrors `ptyApi.onData`'s
// subscribe-returns-unsubscribe pattern. `CH.watchEvents` is a const, never a literal.
// The snapshot push's hold (spec 2026-11-25 §1, the R39 pattern below). Main sends
// `CH.watchSnapshot` as the page finishes loading, which can be before React subscribed. So the
// preload listens from its start and keeps the LATEST snapshot while nothing is subscribed (a newer
// one replaces an older: a snapshot is the whole board, not a delta). A subscribe takes it, once;
// later snapshots go straight to every subscriber. Main schema-checks it before sending; the
// preload only drops a value that is not a plain object. Smoke mode builds no hub and sends none.
let heldSnapshot: WatchSnapshotPayload | null = null
const snapshotSubscribers = new Set<(snapshot: WatchSnapshotPayload) => void>()

// The pushes that follow a snapshot have the same gap before the renderer subscribes: a lost
// `session.removed` leaves a ghost card, a lost `launch:requested` a card with no terminal. So
// each of them (board deltas, launch requests, launch correlations) is listened to from the
// preload's start and QUEUED, in order, until it has a subscriber AND the held snapshot was handed
// over (a delta must never run before the snapshot that would wipe it). A new snapshot clears
// the queues: it already holds their effect. The flush runs in a microtask, so every subscriber of
// one React commit gets it. The queue is bounded; an overflow drops the oldest with a log.
const HELD_PUSHES_MAX = 5000
interface HeldPush<T> {
  subscribe(cb: (payload: T) => void): () => void
  clear(): void
  flush(): void
}
const heldPushes: Pick<HeldPush<unknown>, 'clear' | 'flush'>[] = []
function holdPush<T>(channel: Channel): HeldPush<T> {
  const subscribers = new Set<(payload: T) => void>()
  const queue: T[] = []
  let scheduled = false
  const run = (): void => {
    scheduled = false
    if (heldSnapshot !== null || subscribers.size === 0) return
    for (const payload of queue.splice(0)) for (const cb of [...subscribers]) cb(payload)
  }
  const flush = (): void => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(run)
  }
  ipcRenderer.on(channel, (_evt: unknown, payload: T): void => {
    if (subscribers.size > 0 && heldSnapshot === null && queue.length === 0) {
      for (const cb of [...subscribers]) cb(payload)
      return
    }
    queue.push(payload)
    if (queue.length > HELD_PUSHES_MAX) {
      queue.shift()
      console.warn('[claude-watcher][preload] code=held_push_dropped')
    }
    flush()
  })
  const held: HeldPush<T> = {
    subscribe: (cb) => {
      subscribers.add(cb)
      flush()
      return () => {
        subscribers.delete(cb)
      }
    },
    clear: () => {
      queue.length = 0
    },
    flush
  }
  heldPushes.push(held)
  return held
}

// A plain object is all the preload checks (main validated the shape at source).
const isSnapshot = (raw: unknown): raw is WatchSnapshotPayload =>
  typeof raw === 'object' && raw !== null && Object.getPrototypeOf(raw) === Object.prototype
ipcRenderer.on(CH.watchSnapshot, (_evt: unknown, snapshot: unknown): void => {
  if (!isSnapshot(snapshot)) {
    console.warn('[claude-watcher][preload] code=watch_snapshot_invalid issue=not_object')
    return
  }
  for (const held of heldPushes) held.clear()
  if (snapshotSubscribers.size === 0) {
    heldSnapshot = snapshot
    return
  }
  for (const cb of [...snapshotSubscribers]) cb(snapshot)
})
const heldWatchEvents = holdPush<WatchEventsPayload>(CH.watchEvents)
const heldLaunchRequested = holdPush<LaunchRequestedEvent>(CH.launchRequested)
const heldLaunchTerminalGone = holdPush<LaunchTerminalGoneEvent>(CH.launchTerminalGone)
const heldLaunchCorrelated = holdPush<LaunchCorrelatedEvent>(CH.launchCorrelated)

const watchApi = {
  /** Subscribe to epoch-framed c9watch deltas. Returns an unsubscribe fn. */
  onEvents(cb: (payload: WatchEventsPayload) => void): () => void {
    return heldWatchEvents.subscribe(cb)
  },
  /** Story 1.4 fix — subscribe to the watch CONNECTION state (reconnecting on/off).
   *  This drives the reconnect banner off main's REAL signal, not line silence.
   *  Returns an unsubscribe fn. `CH.watchStatus` is a const, never a literal. */
  onStatus(cb: (status: WatchStatus) => void): () => void {
    const listener = (_evt: unknown, status: WatchStatus): void => cb(status)
    ipcRenderer.on(CH.watchStatus, listener)
    return () => ipcRenderer.removeListener(CH.watchStatus, listener)
  },
  /** Subscribe to the board snapshot main sends on every load of the page (a reload, a crash
   *  recovery); returns the unsubscribe. First hands over the snapshot held while nothing was
   *  subscribed, once. */
  onWatchSnapshot(cb: (snapshot: WatchSnapshotPayload) => void): () => void {
    snapshotSubscribers.add(cb)
    const held = heldSnapshot
    heldSnapshot = null
    if (held !== null) cb(held)
    for (const push of heldPushes) push.flush()
    return () => {
      snapshotSubscribers.delete(cb)
    }
  }
}

export type WatchApi = typeof watchApi

// Story 2.2 (FR-9) — the attention bridge: a push-only main→renderer subscription for the
// in-app jump-to-card signal. The renderer subscribes via `window.attention.onActivate(...)`
// and NEVER touches ipcRenderer directly (contextIsolation stays ON). Mirrors `watchApi`'s
// subscribe-returns-unsubscribe pattern. `CH.attentionActivate` is a const, never a literal.
// It carries the session `id` so the renderer can open that session (main raised the window).
const attentionApi = {
  /** Subscribe to the in-app jump-to-card signal (the operator activated a notification).
   *  Returns an unsubscribe fn. `CH.attentionActivate` is a const, never a literal. */
  onActivate(cb: (payload: AttentionActivatePayload) => void): () => void {
    const listener = (_evt: unknown, payload: AttentionActivatePayload): void => cb(payload)
    ipcRenderer.on(CH.attentionActivate, listener)
    return () => ipcRenderer.removeListener(CH.attentionActivate, listener)
  },

  /** Attention reminders — subscribe to the reminder push (main re-notified a session still
   *  blocked on you). The renderer plays the attention sound on it. Returns an unsubscribe fn.
   *  `CH.attentionReminder` is a const, never a literal. */
  onReminder(cb: (payload: AttentionReminderPayload) => void): () => void {
    const listener = (_evt: unknown, payload: AttentionReminderPayload): void => cb(payload)
    ipcRenderer.on(CH.attentionReminder, listener)
    return () => ipcRenderer.removeListener(CH.attentionReminder, listener)
  },

  /** UX-13 — tell main which terminal the focused view shows (null on the board), so the alert
   *  for the session the operator is typing in is skipped. `CH.viewFocusedTerminal` const. */
  reportFocusedTerminal(terminalId: string | null): void {
    const payload: ViewFocusedTerminalPayload = { terminalId }
    ipcRenderer.send(CH.viewFocusedTerminal, payload)
  }
}

export type AttentionApi = typeof attentionApi

// Story 2.4 — the settings bridge: typed invoke wrappers over CH.settingsGet/CH.settingsSet.
// The renderer reads/writes settings via `window.settings.*` and NEVER touches ipcRenderer or
// electron-store directly (contextIsolation stays ON; MAIN owns the persisted authority — F4).
// Mirrors `ptyApi.smokeConfig`'s invoke pattern. `CH.*` consts, never string literals.
const settingsApi = {
  /** Read the current persisted settings (main is the authority). */
  get(): Promise<Settings> {
    return ipcRenderer.invoke(CH.settingsGet)
  },
  /** Apply a partial settings patch; main validates (parse-and-throw on bad input), persists,
   *  and returns the new validated settings. Rejects the promise on invalid input. */
  set(patch: SettingsPatch): Promise<Settings> {
    return ipcRenderer.invoke(CH.settingsSet, patch)
  }
}

export type SettingsApi = typeof settingsApi

// Story 3.1 (FR-10) — the embedded-terminal bridge. The renderer reaches the PTY ONLY
// through this typed bridge + the transferred MessagePort — NEVER ipcRenderer/Node directly
// (F4; contextIsolation stays ON). The LIFECYCLE/control rides typed IPC (CH.* consts):
// open/resize/stop + the dead-terminal onExit push. The BYTE path rides the MessagePort that
// `terminal:open` transfers — delivered to the renderer via the main-world-port pattern.
//
// Story 5.1 fix: `contextBridge` CANNOT marshal a live `MessagePort` as a function-call
// argument across the isolated→main world boundary — it arrives stripped of its methods
// (`port.start`/`port.postMessage`/`onmessage` undefined). The ONLY supported way to get
// a live port into the sandboxed main world is the documented Electron "MessagePort in the
// main world" pattern: preload forwards the real port via `window.postMessage(tag, '*', [port])`
// (from the isolated world — which shares the SAME window event loop as the main world),
// and the renderer reads `e.ports[0]` from a `window` `'message'` listener.
// `CH.terminalOpen` stays the lifecycle/port-transfer channel; NO new IPC channel.
// `TERMINAL_PORT_TAG` is the shared payload tag (NOT a CH.* channel; ipc.md no-literal-channels
// targets ipcMain/ipcRenderer call sites, NOT window.postMessage tags).
const terminalApi = {
  /** Open a terminal for `terminalId` with a per-open `openToken` (Story 5.4 — fresh per
   *  create-effect run; disambiguates a re-open of the same id). Main spawns a pty + transfers the
   *  MessagePort the bytes ride, echoing the token. The preload forwards the real port to the main
   *  world via `window.postMessage({ tag: TERMINAL_PORT_TAG, terminalId, openToken }, '*', [port])`
   *  so the renderer can pair THIS port to THIS open via a `window` `'message'` listener (the
   *  documented Electron main-world-port pattern). Returns an unsubscribe fn (call on cleanup). */
  open(terminalId: string, openToken: string): () => void {
    const listener = (
      event: Electron.IpcRendererEvent,
      payload: { terminalId: string; openToken: string }
    ): void => {
      // Fire only for THIS terminalId AND THIS open's token (Story 5.4). The CH.terminalOpen reply
      // channel is shared across terminals AND across re-opens of the same terminalId (a StrictMode
      // dev double-mount, or Reopen) — matching terminalId alone could forward the STALE port from a
      // prior open of the same id. Preserve on-before-send ordering (listener registered BEFORE
      // send, so the reply from main cannot be missed — src/preload/index.ts ordering invariant).
      const port = event.ports[0]
      if (payload.terminalId === terminalId && payload.openToken === openToken && port) {
        // Forward the REAL port into the main world via window.postMessage. The isolated world
        // shares the same window event loop; the transfer list delivers a live port the renderer
        // reads as `e.ports[0]` from a `window` `'message'` listener. Echo the token so the
        // renderer pairs THIS port to THIS open.
        window.postMessage({ tag: TERMINAL_PORT_TAG, terminalId, openToken }, '*', [port])
      }
    }
    // Register listener BEFORE send (on-before-send ordering — cannot miss the reply).
    ipcRenderer.on(CH.terminalOpen, listener)
    ipcRenderer.send(CH.terminalOpen, { terminalId, openToken })
    return () => ipcRenderer.removeListener(CH.terminalOpen, listener)
  },
  /** Resize the terminal's pty (renderer computed cols/rows via fit() FIRST; main resizes the
   *  pty FIRST, then the terminal reflows — terminal.md). Rejects on a malformed dim. */
  resize(terminalId: string, cols: number, rows: number): Promise<void> {
    return ipcRenderer.invoke(CH.terminalResize, { terminalId, cols, rows })
  },
  /** Stop + destroy the terminal (port.close() THEN pty.kill() in main).
   *  Story 5.6 — the optional `openToken` lets the manager identify and no-op a stale
   *  StrictMode cleanup-stop (where the token no longer matches the current open). Omitting it
   *  (user-initiated stop from StopConfirm / dead-pane Stop) is an unconditional kill. */
  stop(terminalId: string, openToken?: string): Promise<void> {
    return ipcRenderer.invoke(CH.terminalStop, {
      terminalId,
      ...(openToken !== undefined ? { openToken } : {})
    })
  },
  /** Subscribe to the dead-terminal push (the pty exited/died). Returns an unsubscribe fn.
   *  Drives the per-terminal "Terminal exited." pane (UX-DR18). `CH.terminalExit` is a const. */
  onExit(cb: (info: TerminalExitEvent) => void): () => void {
    const listener = (_evt: unknown, info: TerminalExitEvent): void => cb(info)
    ipcRenderer.on(CH.terminalExit, listener)
    return () => ipcRenderer.removeListener(CH.terminalExit, listener)
  },
  /** Subscribe to the size-owner push (spec 2026-11-25 §4): who owns a terminal's pty size, and the
   *  size it has. Returns an unsubscribe fn. `CH.terminalSizeOwner` is a const. */
  onSizeOwner(cb: (event: TerminalSizeOwnerEvent) => void): () => void {
    const listener = (_evt: unknown, event: TerminalSizeOwnerEvent): void => cb(event)
    ipcRenderer.on(CH.terminalSizeOwner, listener)
    return () => ipcRenderer.removeListener(CH.terminalSizeOwner, listener)
  }
}

export type TerminalApi = typeof terminalApi

// Card shell pane — `window.shell`: open (or find) the plain-shell companion of a launched terminal.
// ONE invoke; the shell's bytes then ride the existing `window.terminal` bridge under the returned
// id. The renderer never names a folder — main reads its own recipe.
const shellApi = {
  /** Resolves `{ terminalId }` (`<parentTerminalId>:shell`). Rejects with `terminal_not_found`
   *  (not an app-launched terminal) or `folder_missing`; the caller maps the code to copy. */
  open(parentTerminalId: string): Promise<ShellOpenResult> {
    const req: ShellOpenRequest = { parentTerminalId }
    return ipcRenderer.invoke(CH.shellOpen, req)
  }
}

export type ShellApi = typeof shellApi

// Story 3.2 (FR-11) — the in-app LAUNCH bridge. The renderer triggers the native KDE directory
// picker + the raw `claude` launch ONLY through this typed bridge — NEVER ipcRenderer/Node or a
// dialog directly (F2/F8; contextIsolation stays ON). Both are typed invokes (CH.* consts):
//   - `pickDirectory()` opens the OS dialog in MAIN and returns the chosen path or null on cancel.
//   - `launch(cwd)` asks main to spawn raw `claude` in `cwd`; main parse-and-throws the untrusted
//     cwd at the boundary and returns the opaque terminalId the EmbeddedTerminal opens against.
// Mirrors `settingsApi`'s invoke pattern. `CH.*` consts, never string literals.
const launchApi = {
  /** Open the native KDE directory chooser (MAIN). Resolves to the chosen path, or null on
   *  cancel (cancel ⇒ no-op — UX-DR23). The renderer NEVER opens a dialog itself. */
  pickDirectory(req?: SessionPickDirectoryRequest): Promise<SessionPickDirectoryResult> {
    // R26 — `req` names the workspace whose default folder the picker opens at (an id, never a
    // path). Omitted ⇒ the active workspace's. Main parse-and-throws it.
    return req === undefined
      ? ipcRenderer.invoke(CH.sessionPickDirectory)
      : ipcRenderer.invoke(CH.sessionPickDirectory, req)
  },
  /** Launch raw `claude` in `cwd` under the operator-typed `name` (from the create-time prompt;
   *  prefilled with the cwd basename). Main validates BOTH (parse-and-throw on bad input),
   *  spawns the PTY, and returns `{ terminalId }`. Rejects the promise on an invalid cwd or a
   *  blank / over-long name — in which case nothing spawns. The caller logs a `code=` only,
   *  never the name or the path. */
  launch(cwd: string, name: string): Promise<SessionLaunchResult> {
    const req: SessionLaunchRequest = { cwd, name }
    return ipcRenderer.invoke(CH.sessionLaunch, req)
  },
  /** Session-naming A2 — retitle an EXISTING session by its stable session id (the launch-minted
   *  uuid, NEVER a pid or terminalId). Main validates with the SAME `SessionNameSchema` the
   *  create-time launch uses and parse-and-throws on bad input, so this REJECTS on a blank /
   *  whitespace-only / over-long / control-char name and nothing is renamed. Resolves to void —
   *  the retitled card arrives separately as a `session.updated` delta over CH.watchEvents. An
   *  unknown id resolves quietly (main treats it as a no-op). The caller logs a `code=` only,
   *  never the name. */
  rename(id: string, name: string): Promise<void> {
    const req: SessionRenameRequest = { id, name }
    return ipcRenderer.invoke(CH.sessionRename, req)
  },
  /** Workspaces — move an existing card to another workspace by its stable session id. Returns
   *  void; the moved card arrives as a normal `session.updated` delta. */
  setWorkspace(sessionId: string, workspaceId: string): Promise<void> {
    const req: SessionSetWorkspaceRequest = { sessionId, workspaceId }
    return ipcRenderer.invoke(CH.sessionSetWorkspace, req)
  },
  /** Tags — turn ONE tag on or off on a live card by its stable session id. Rejects with
   *  `session_not_found` / `tag_not_found` / `tag_out_of_scope`; resolves with the card's tags
   *  after the write (the tagged card itself arrives as a `session.updated` delta first). */
  setTag(id: string, tagId: string, on: boolean): Promise<{ tagIds: string[] }> {
    const req: TagToggle = { id, tagId, on }
    return ipcRenderer.invoke(CH.sessionTag, req)
  },
  /** Session templates — launch `claude` from a saved template by its stable id. Main
   *  resolves the template's flags (cwd/model/permissionMode) from its own validated store
   *  and returns `{ terminalId }` exactly like `launch(cwd, name)`. The renderer never carries
   *  the template's flags itself — only the `templateId` + operator-typed `name`. */
  launchFromTemplate(templateId: string, name: string): Promise<SessionLaunchResult> {
    const req: SessionLaunchFromTemplateRequest = { templateId, name }
    return ipcRenderer.invoke(CH.sessionLaunchFromTemplate, req)
  },
  /** Deterministic-attention — report "the operator is viewing this session" (active rail tab,
   *  focused window). Main demotes ONLY a YourTurn session to idle; questions/permissions are
   *  untouched (they clear on reply). Resolves void; the calmed card arrives as a normal
   *  `session.updated` delta. Rejects on a blank id (parse-and-throw at the main boundary). */
  markSeen(id: string): Promise<void> {
    const req: SessionSeenRequest = { id }
    return ipcRenderer.invoke(CH.sessionSeen, req)
  },
  /** Story 3.4 (FR-16) — subscribe to the launch CORRELATION push (the `{ terminalId, sessionId }`
   *  binding, pushed after a mint and after a `/clear` rebind). The renderer builds a
   *  `terminalIdBySessionId` view-state from it so the attention rail can switch the visible
   *  terminal by session id. Returns an unsubscribe fn. Mirrors `attentionApi.onActivate` exactly
   *  (subscribe-returns-unsubscribe). `CH.launchCorrelated` is a const, never a literal. */
  onCorrelated(cb: (event: LaunchCorrelatedEvent) => void): () => void {
    return heldLaunchCorrelated.subscribe(cb)
  },
  /** Programmatic API — subscribe to `launch:requested` (main asks the renderer to open a
   *  terminal for an API-created card). Subscribe-returns-unsubscribe, like onCorrelated. */
  onLaunchRequested(cb: (event: LaunchRequestedEvent) => void): () => void {
    return heldLaunchRequested.subscribe(cb)
  },
  /** A session terminal stopped by a caller that is not this window (a phone Archive or Delete):
   *  drop its entry. Returns an unsubscribe fn. */
  onTerminalGone(cb: (event: LaunchTerminalGoneEvent) => void): () => void {
    return heldLaunchTerminalGone.subscribe(cb)
  },
  /** Past sessions (D-3) — ARCHIVE this terminal's session: stop the pty, keep a record in the
   *  history, remove the card. No confirmation; reversible through `Past sessions`. */
  archiveSession(terminalId: string): Promise<void> {
    const req: SessionArchiveRequest = { terminalId }
    return ipcRenderer.invoke(CH.sessionArchive, req)
  },
  /** Past sessions (D-3/D-4) — DELETE: stop the pty, remove any record, remove the card. Claude's
   *  own files are never touched. Main finds the record itself, an already-exited pane's included
   *  (the terminal's last bound id); `sessionId` is only the renderer's hint for the pane (null
   *  before correlation and once the card is gone). */
  deleteSession(terminalId: string, sessionId: string | null): Promise<void> {
    const req: SessionDeleteRequest = { terminalId, sessionId }
    return ipcRenderer.invoke(CH.sessionDelete, req)
  }
}

export type LaunchApi = typeof launchApi

// Session templates — typed invoke wrappers over CH.templates*. `remove`, not `delete`
// (reserved word), so the store and the bridge share one verb.
const templatesApi = {
  list(): Promise<Template[]> {
    return ipcRenderer.invoke(CH.templatesList)
  },
  save(req: TemplateSaveRequest): Promise<TemplatesSaveResult> {
    return ipcRenderer.invoke(CH.templatesSave, req)
  },
  remove(id: string): Promise<Template[]> {
    const req: TemplateDeleteRequest = { id }
    return ipcRenderer.invoke(CH.templatesDelete, req)
  },
  setFavorite(id: string, favorite: boolean): Promise<Template[]> {
    const req: TemplateSetFavoriteRequest = { id, favorite }
    return ipcRenderer.invoke(CH.templatesSetFavorite, req)
  }
}
export type TemplatesApi = typeof templatesApi

// Past sessions — typed invoke wrappers over CH.pastSession*. `forget`, not `delete`
// (reserved word and a different act: Delete is the card's exit; Forget drops a record).
const pastSessionsApi = {
  list(): Promise<PastSession[]> {
    return ipcRenderer.invoke(CH.pastSessionsList)
  },
  forget(id: string): Promise<PastSession[]> {
    const req: PastSessionForgetRequest = { id }
    return ipcRenderer.invoke(CH.pastSessionsForget, req)
  },
  /** Turn ONE tag on or off on an ended record. Rejects with `session_not_found` /
   *  `already_open` / `tag_not_found` / `tag_out_of_scope` / `store_write_failed`; resolves with
   *  the new list. */
  setTag(id: string, tagId: string, on: boolean): Promise<PastSession[]> {
    const req: TagToggle = { id, tagId, on }
    return ipcRenderer.invoke(CH.pastSessionTag, req)
  },
  /** Subscribe to the push after any change to the listed records; returns the unsubscribe. */
  onChanged(cb: () => void): () => void {
    const listener = (): void => cb()
    ipcRenderer.on(CH.pastSessionsChanged, listener)
    return () => ipcRenderer.removeListener(CH.pastSessionsChanged, listener)
  },
  /** Resume a record as a live card. Rejects with `not_found` / `folder_missing` /
   *  `already_open` (mapped to copy in the dialog; `already_open` first takes the view to the live
   *  card when the renderer knows it). Resolves with the launch to open. */
  open(id: string): Promise<PastSessionOpenResult> {
    const req: PastSessionOpenRequest = { id }
    return ipcRenderer.invoke(CH.pastSessionOpen, req)
  },
  /** UX-10 — resume the conversation a DEAD terminal last ran (main resolves the id from its own
   *  launch record). Same refusals as `open`; resolves with the launch to open. */
  resumeTerminal(terminalId: string): Promise<PastSessionOpenResult> {
    const req: PastSessionResumeTerminalRequest = { terminalId }
    return ipcRenderer.invoke(CH.pastSessionResumeTerminal, req)
  },
  /** Resume by id — a claude session the app did not launch, into the ACTIVE workspace (main
   *  reads its folder and name from claude's transcript). Same refusals as `open`, plus
   *  `invalid_id` / `workspace_not_found`; resolves with the launch to open. */
  resumeById(id: string, workspaceId: string): Promise<PastSessionOpenResult> {
    const req: PastSessionImportRequest = { id, workspaceId }
    return ipcRenderer.invoke(CH.pastSessionImport, req)
  }
}
export type PastSessionsApi = typeof pastSessionsApi

// Phrase shortcuts — typed invoke wrappers over CH.shortcuts*. `remove`, not `delete`
// (reserved word), so the store and the bridge share one verb — same as templatesApi.
const shortcutsApi = {
  list(): Promise<Shortcut[]> {
    return ipcRenderer.invoke(CH.shortcutsList)
  },
  save(req: ShortcutSaveRequest): Promise<ShortcutsSaveResult> {
    return ipcRenderer.invoke(CH.shortcutsSave, req)
  },
  remove(id: string): Promise<Shortcut[]> {
    const req: ShortcutDeleteRequest = { id }
    return ipcRenderer.invoke(CH.shortcutsDelete, req)
  },
  setFavorite(id: string, favorite: boolean): Promise<Shortcut[]> {
    const req: ShortcutSetFavoriteRequest = { id, favorite }
    return ipcRenderer.invoke(CH.shortcutsSetFavorite, req)
  }
}
export type ShortcutsApi = typeof shortcutsApi

// Workspaces — typed invoke wrappers over CH.workspaces*. `remove`, not `delete` (reserved
// word), so the store and the bridge share one verb — same as templatesApi.
const workspacesApi = {
  list(): Promise<WorkspacesListResult> {
    return ipcRenderer.invoke(CH.workspacesList)
  },
  save(req: WorkspaceSaveRequest): Promise<WorkspacesSaveResult> {
    return ipcRenderer.invoke(CH.workspacesSave, req)
  },
  remove(id: string): Promise<WorkspacesListResult> {
    const req: WorkspaceDeleteRequest = { id }
    return ipcRenderer.invoke(CH.workspacesDelete, req)
  },
  setActive(id: string): Promise<WorkspacesListResult> {
    const req: WorkspaceSetActiveRequest = { id }
    return ipcRenderer.invoke(CH.workspacesSetActive, req)
  }
}
export type WorkspacesApi = typeof workspacesApi

// Tags — typed invoke wrappers over CH.tags*. `remove`, not `delete` (reserved word) — the same
// verb as templatesApi.
const tagsApi = {
  list(): Promise<Tag[]> {
    return ipcRenderer.invoke(CH.tagsList)
  },
  save(req: TagSaveRequest): Promise<TagsSaveResult> {
    return ipcRenderer.invoke(CH.tagsSave, req)
  },
  remove(id: string): Promise<Tag[]> {
    const req: TagDeleteRequest = { id }
    return ipcRenderer.invoke(CH.tagsDelete, req)
  }
}
export type TagsApi = typeof tagsApi

// Rules — typed invoke wrappers over CH.rules*. `remove`, not `delete` (reserved word).
const rulesApi = {
  list(): Promise<RulesListResult> {
    return ipcRenderer.invoke(CH.rulesList)
  },
  save(req: RuleSaveRequest): Promise<RulesSaveResult> {
    return ipcRenderer.invoke(CH.rulesSave, req)
  },
  remove(id: string): Promise<RulesListResult> {
    const req: RuleDeleteRequest = { id }
    return ipcRenderer.invoke(CH.rulesDelete, req)
  },
  /** Put the rule at FINAL index `toIndex` in the run order. */
  move(id: string, toIndex: number): Promise<RulesListResult> {
    const req: RuleMoveRequest = { id, toIndex }
    return ipcRenderer.invoke(CH.rulesMove, req)
  }
}
export type RulesApi = typeof rulesApi

// Goals — typed invoke wrappers over CH.goals*. Ids and intents only: a goal's folder is whatever
// main's own picker returns, so `pickFolder` carries the goal id and nothing else. `onChanged` is
// the main → renderer push after any change (a session closing a task, a cascade).
const goalsApi = {
  list(): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsList)
  },
  saveGoal(req: GoalSaveRequest): Promise<GoalsSaveGoalResult> {
    return ipcRenderer.invoke(CH.goalsSaveGoal, req)
  },
  deleteGoal(id: string): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsDeleteGoal, { id })
  },
  pickFolder(goalId: string): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsPickFolder, { goalId })
  },
  /** `Save to GOALS.md`. On always rewrites the goal folder's file (also `Try again`). */
  setSaveToFile(goalId: string, on: boolean): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsSetSaveToFile, { goalId, on })
  },
  saveTask(req: TaskSaveRequest): Promise<GoalsSaveTaskResult> {
    return ipcRenderer.invoke(CH.goalsSaveTask, req)
  },
  deleteTask(id: string): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsDeleteTask, { id })
  },
  setTaskStatus(id: string, status: TaskStatus): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsSetTaskStatus, { id, status })
  },
  linkTask(taskId: string, sessionId: string): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsLinkTask, { taskId, sessionId })
  },
  unlinkTask(taskId: string, sessionId: string): Promise<GoalsView> {
    return ipcRenderer.invoke(CH.goalsUnlinkTask, { taskId, sessionId })
  },
  /** Start one session per group of open tasks. Ids, the goal id and the markDone switch only. */
  start(req: GoalsStartRequest): Promise<GoalsStartResult> {
    return ipcRenderer.invoke(CH.goalsStart, req)
  },
  /** "Plan with Claude": one planner session on the goal. The goal id only. */
  plan(goalId: string): Promise<GoalsStartResult> {
    return ipcRenderer.invoke(CH.goalsPlan, { goalId })
  },
  /** Accept (with the possibly edited groups of task ids) or Reject a planner's proposal. */
  decideProposal(req: ProposalDecideRequest): Promise<GoalsDecideResult> {
    return ipcRenderer.invoke(CH.goalsDecideProposal, req)
  },
  /** Subscribe to the push; returns the unsubscribe. `CH.goalsChanged` is a const, never a literal. */
  onChanged(cb: (view: GoalsView) => void): () => void {
    const listener = (_evt: unknown, view: GoalsView): void => cb(view)
    ipcRenderer.on(CH.goalsChanged, listener)
    return () => ipcRenderer.removeListener(CH.goalsChanged, listener)
  }
}
export type GoalsApi = typeof goalsApi

// The result push's hold (rulings R39, R43). Main sends a result once the window's page has loaded
// (`did-finish-load`, main/ipc/extractResultPush.ts), which can be before React subscribed. So the
// preload listens from its start and HOLDS each result while nothing is subscribed: the newest
// HELD_RESULTS_MAX, in order. The values are opaque here: main schema-checks every result before it
// sends, and the renderer parses each one where it turns it into a toast (lib/memoryToasts.ts); the
// preload only drops a value that is not a plain object. A subscribe takes what is held, once, in
// order; later results go straight to every subscriber. An unsubscribe then a subscribe again
// (React strict mode, a remount) holds what came in between, so nothing is shown twice and nothing
// is lost. Under SMOKE main opens no memory and sends nothing, so this listener stays idle.
const HELD_RESULTS_MAX = 50
const heldResults: object[] = []
const resultSubscribers = new Set<(raw: object) => void>()
ipcRenderer.on(CH.memoryExtractResult, (_evt: unknown, raw: unknown): void => {
  if (typeof raw !== 'object' || raw === null || Object.getPrototypeOf(raw) !== Object.prototype) {
    console.warn('[claude-watcher][memory] code=memory_extract_result_invalid issue=not_object')
    return
  }
  if (resultSubscribers.size === 0) {
    heldResults.push(raw)
    if (heldResults.length > HELD_RESULTS_MAX) {
      heldResults.shift()
      console.warn('[claude-watcher][memory] code=memory_extract_result_held_dropped')
    }
    return
  }
  for (const cb of [...resultSubscribers]) cb(raw)
})

// Memory — typed invoke wrappers over CH.memory* (spec 2026-11-11). The operator's dialog lists,
// reads and changes items; main stamps the writer (operator), basis and origin, never the renderer.
// `onChanged` is main's push after any change, whoever made it: it carries nothing, so the dialog
// lists again. Every refusal is a code (`memory_unavailable` while memory is off; `activity`
// still answers). `onExtractResult` is main's push after a save from a session: counts, the
// session's name and codes, never memory text; the preload holds it until a subscribe (above) and
// the renderer parses it.
const memoryApi = {
  list(req: MemoryListRequest): Promise<MemoryListResult> {
    return ipcRenderer.invoke(CH.memoryList, req)
  },
  get(id: string): Promise<MemoryGetResult> {
    return ipcRenderer.invoke(CH.memoryGet, { id })
  },
  create(req: MemoryCreateRequest): Promise<MemoryItem> {
    return ipcRenderer.invoke(CH.memoryCreate, req)
  },
  /** Appends a version; the old text stays in the item's history. */
  edit(req: MemoryEditRequest): Promise<MemoryItem> {
    return ipcRenderer.invoke(CH.memoryEdit, req)
  },
  setState(id: string, state: MemoryState): Promise<MemoryItem> {
    return ipcRenderer.invoke(CH.memorySetState, { id, state })
  },
  setPinned(id: string, pinned: boolean): Promise<MemoryItem> {
    return ipcRenderer.invoke(CH.memorySetPinned, { id, pinned })
  },
  remove(id: string): Promise<void> {
    return ipcRenderer.invoke(CH.memoryDelete, { id })
  },
  /** Appends the text of the version saved at `versionAt` as the newest. */
  restore(id: string, versionAt: number): Promise<MemoryItem> {
    return ipcRenderer.invoke(CH.memoryRestore, { id, versionAt })
  },
  /** What memory did for one session: the index it got (at launch, or the mod's last index ask;
   *  none in the window a resume came back into) and what it pulled or saved. */
  activity(sessionId: string): Promise<MemoryActivity> {
    return ipcRenderer.invoke(CH.memoryActivity, { sessionId })
  },
  /** How many items one session saved (the session Delete confirm shows it). */
  sessionCount(sessionId: string): Promise<number> {
    return ipcRenderer.invoke(CH.memorySessionCount, { sessionId })
  },
  /** Deletes every item one session saved; answers how many. Only the Delete confirm's ticked
   *  box calls it, after the session itself is deleted. */
  removeSession(sessionId: string): Promise<number> {
    return ipcRenderer.invoke(CH.memoryDeleteSession, { sessionId })
  },
  /** Subscribe to the push; returns the unsubscribe. `CH.memoryChanged` is a const, never a literal. */
  onChanged(cb: () => void): () => void {
    const listener = (): void => cb()
    ipcRenderer.on(CH.memoryChanged, listener)
    return () => ipcRenderer.removeListener(CH.memoryChanged, listener)
  },
  /** One page of a workspace's commands that worked (the Commands page), newest first. */
  commands(req: {
    workspaceId: string
    query: string | null
    offset: number
    limit: number
  }): Promise<MemoryCommandsResult> {
    return ipcRenderer.invoke(CH.memoryCommands, req)
  },
  /** Deletes one command row; the page lists again on `memory:changed`. */
  removeCommand(id: string): Promise<void> {
    return ipcRenderer.invoke(CH.memoryDeleteCommand, { id })
  },
  /** Subscribe to what each save from a session did; returns the unsubscribe. First hands over
   *  the results held while nothing was subscribed (the hold above), once, in order. Each value
   *  is a plain object the caller still parses (`MemoryExtractResultSchema`). */
  onExtractResult(cb: (raw: object) => void): () => void {
    resultSubscribers.add(cb)
    for (let next = heldResults.shift(); next !== undefined; next = heldResults.shift()) cb(next)
    return () => {
      resultSubscribers.delete(cb)
    }
  }
}
export type MemoryApi = typeof memoryApi

// Story 3.5 (SM-2) — the telemetry bridge: a renderer→main invoke for the acknowledge signal.
// The renderer signals the acknowledge moment via `window.telemetry.acknowledge(...)` and NEVER
// touches ipcRenderer directly (contextIsolation stays ON). MAIN computes the wait duration.
// `CH.telemetryAcknowledge` is a const, never a string literal (no-literal-channels). The arg is
// UNTRUSTED cross-process input → parse-and-throw at the main boundary (zod-boundaries.md).
// Mirrors `settingsApi.set`'s invoke pattern. Returns void (duration computed + stored in MAIN).
// [Source: story 3.5 Task 3.4; FROZEN-3; .claude/rules/ipc.md]
const telemetryApi = {
  /** Signal the acknowledge moment to MAIN (session looked at / opened). MAIN reads the tracker
   *  for `enteredColumnAt`, computes `waitMs`, and appends the telemetry event. `sessionId` is
   *  the stable session UUID (never pid); `acknowledgedAt` is `Date.now()` from the renderer.
   *  Rejects the promise on an invalid arg (parse-and-throw at the main boundary). */
  acknowledge(sessionId: string, acknowledgedAt: number): Promise<void> {
    const req: TelemetryAcknowledgeRequest = { sessionId, acknowledgedAt }
    return ipcRenderer.invoke(CH.telemetryAcknowledge, req)
  }
}

export type TelemetryApi = typeof telemetryApi

// Story 4.2 (FR-14) — the quit-guard bridge. The renderer triggers the quit flow and
// renders the Quit-guard modal ONLY through this typed bridge — NEVER ipcRenderer/Node
// directly (contextIsolation stays ON; FROZEN #5). Three typed invokes (CH.* consts):
//   - `requestQuit()` → app:request-quit → main app.quit() (the Ctrl+Q one chokepoint).
//   - `confirm()` → quit:confirm → main proceeds: isQuitting, teardown, quit.
//   - `cancel()` → quit:cancel → main clears pending-quit state; no teardown.
// One subscription:
//   - `onGuardShow(cb)` → subscribe to quit:guard-show (main pushes when ≥1 live session).
//     Returns an unsubscribe fn (subscribe-returns-unsubscribe — mirrors attentionApi.onActivate).
// Mirrors `settingsApi.*` invoke pattern + `attentionApi.onActivate` subscription pattern.
// CH.* consts, never string literals (no-literal-channels).
// [Source: story 4.2 Task 3.4; .claude/rules/ipc.md; FROZEN #3/#5; src/preload/index.ts (patterns)]
const quitApi = {
  /** Ask main to begin a true quit (→ app.quit() → the ONE before-quit decision). Ctrl+Q
   *  chokepoint — the renderer NEVER calls app.quit() directly (sandboxed). Returns void. */
  requestQuit(): Promise<void> {
    return ipcRenderer.invoke(CH.appRequestQuit)
  },
  /** Confirm "Quit anyway" — main proceeds: teardown + quit. Returns void. */
  confirm(): Promise<void> {
    return ipcRenderer.invoke(CH.quitConfirm)
  },
  /** Cancel — main clears the pending-quit state; no teardown; every PTY stays live. Returns void. */
  cancel(): Promise<void> {
    return ipcRenderer.invoke(CH.quitCancel)
  },
  /** Subscribe to the guard-show push (main → renderer). Returns an unsubscribe fn.
   *  Mirrors attentionApi.onActivate (subscribe-returns-unsubscribe). CH.quitGuardShow const. */
  onGuardShow(cb: (payload: QuitGuardPayload) => void): () => void {
    const listener = (_evt: unknown, payload: QuitGuardPayload): void => cb(payload)
    ipcRenderer.on(CH.quitGuardShow, listener)
    return () => ipcRenderer.removeListener(CH.quitGuardShow, listener)
  }
}

export type QuitApi = typeof quitApi

// Terminal clipboard feature — the OS clipboard text bridge. Power stays in MAIN (Electron
// `clipboard` module; the sandboxed renderer NEVER touches the OS clipboard directly —
// security posture). Both are typed invokes (CH.* consts; never a string literal):
//   - `readText()` → reads the current clipboard text; returns '' for image-only clipboards.
//   - `writeText(text)` → writes text to the OS clipboard; main parse-and-throws the untrusted
//     text arg at the boundary (zod-boundaries.md IPC-arg row). Rejects on a non-string arg.
// The IMAGE path does NOT ride this bridge — the renderer forwards `\x16` via the existing
// port input frame and `claude` reads the OS image itself. No image bytes cross the seam.
// [Source: spec-terminal-clipboard.md; .claude/rules/ipc.md; .claude/rules/zod-boundaries.md]
const clipboardApi = {
  /** Read the current OS clipboard text. Returns '' if the clipboard has no text (e.g.
   *  image-only clipboard), which the renderer uses to disable the Paste menu entry. */
  readText(): Promise<string> {
    return ipcRenderer.invoke(CH.clipboardReadText)
  },
  /** Write text to the OS clipboard. Main validates the arg (parse-and-throw on non-string);
   *  rejects the promise on an invalid arg. NEVER log the text value (user content). */
  writeText(text: string): Promise<void> {
    return ipcRenderer.invoke(CH.clipboardWriteText, { text })
  }
}

export type ClipboardApi = typeof clipboardApi

// Programmatic API — the token bridge. Main owns the token file; the renderer only shows it.
const apiApi = {
  getToken(): Promise<ApiTokenResult> {
    return ipcRenderer.invoke(CH.apiTokenGet)
  },
  regenerateToken(): Promise<ApiTokenResult> {
    return ipcRenderer.invoke(CH.apiTokenRegenerate)
  }
}

export type ApiApi = typeof apiApi

// Custom themes — the theme bridge. Main owns the folder, the load and the push; the renderer
// lists, reloads, opens the folder, and subscribes to the applied bundle. CH.* consts only.
const themesApi = {
  list(): Promise<ThemeSummary[]> {
    return ipcRenderer.invoke(CH.themesList)
  },
  reload(): Promise<ThemeApplyResult> {
    return ipcRenderer.invoke(CH.themeReload)
  },
  openFolder(): Promise<void> {
    return ipcRenderer.invoke(CH.themesOpenFolder)
  },
  /** Subscribe to the composed bundle push (start, a themeId change, a reload). Returns unsubscribe. */
  onApplied(cb: (bundle: ThemeBundle) => void): () => void {
    const listener = (_evt: unknown, bundle: ThemeBundle): void => cb(bundle)
    ipcRenderer.on(CH.themeApplied, listener)
    return () => ipcRenderer.removeListener(CH.themeApplied, listener)
  }
}

export type ThemesApi = typeof themesApi

// External links — the terminal's links reach the OS default browser ONLY through main, which
// gates the scheme (http/https) and calls shell.openExternal. File paths go as text + terminal id;
// main resolves and checks them. CH.* consts only.
const linksApi = {
  openExternal(url: string): Promise<void> {
    return ipcRenderer.invoke(CH.linkOpenExternal, { url })
  },
  /** Indexes of the candidates that are existing files, resolved by main against the terminal's folder. */
  checkPaths(terminalId: string, candidates: string[]): Promise<number[]> {
    return ipcRenderer.invoke(CH.pathCheck, { terminalId, candidates })
  },
  /** Opens the file (or shows a runnable one in its folder); the answer is a value, not a throw. */
  openPath(
    terminalId: string,
    text: string
  ): Promise<{ ok: true; how: 'opened' | 'shown' } | { ok: false; code: 'file_not_found' }> {
    return ipcRenderer.invoke(CH.pathOpen, { terminalId, text })
  }
}

export type LinksApi = typeof linksApi

// Server health (UX-05, R11) — are the hook ingest and the API listening? The renderer asks once
// on mount and then follows the push. CH.* consts only.
const serverHealthApi = {
  get(): Promise<ServerHealth> {
    return ipcRenderer.invoke(CH.serverHealthGet)
  },
  /** Subscribe to every change. Returns unsubscribe. */
  onChanged(cb: (health: ServerHealth) => void): () => void {
    const listener = (_evt: unknown, health: ServerHealth): void => cb(health)
    ipcRenderer.on(CH.serverHealth, listener)
    return () => ipcRenderer.removeListener(CH.serverHealth, listener)
  }
}

export type ServerHealthApi = typeof serverHealthApi

// Storage health (UX-06, UX-07) — store files that could not be read or written. The renderer
// asks once on mount and then follows the push. CH.* consts only.
const storageHealthApi = {
  get(): Promise<StorageHealth> {
    return ipcRenderer.invoke(CH.storageHealthGet)
  },
  /** Subscribe to every change. Returns unsubscribe. */
  onChanged(cb: (health: StorageHealth) => void): () => void {
    const listener = (_evt: unknown, health: StorageHealth): void => cb(health)
    ipcRenderer.on(CH.storageHealth, listener)
    return () => ipcRenderer.removeListener(CH.storageHealth, listener)
  }
}

export type StorageHealthApi = typeof storageHealthApi

// The phone remote (spec 2026-11-25 §5, §6) — Settings → Phone. Main owns the server, the pairing
// and the device; the renderer asks for the state once, follows the push, and sends four requests.
// CH.* consts only.
const remoteApi = {
  getState(): Promise<RemoteState> {
    return ipcRenderer.invoke(CH.remoteState)
  },
  /** Subscribe to every health or device change. Returns unsubscribe. */
  onState(cb: (state: RemoteState) => void): () => void {
    const listener = (_evt: unknown, state: RemoteState): void => cb(state)
    ipcRenderer.on(CH.remoteState, listener)
    return () => ipcRenderer.removeListener(CH.remoteState, listener)
  },
  setEnabled(enabled: boolean): Promise<RemoteState> {
    return ipcRenderer.invoke(CH.remoteSetEnabled, { enabled })
  },
  pairStart(): Promise<RemotePairStartResult> {
    return ipcRenderer.invoke(CH.remotePairStart)
  },
  revoke(): Promise<void> {
    return ipcRenderer.invoke(CH.remoteRevoke)
  }
}

export type RemoteApi = typeof remoteApi

// Context (spec 2026-10-18 §4) — what a session's claude loaded, and its instruction files'
// history. The renderer sends a session id + file index or a version id, never a path. A refusal
// rejects with its code (contextCopy.ts maps it). CH.* consts only.
const contextApi = {
  getSetup(sessionId: string): Promise<SessionSetupState> {
    return ipcRenderer.invoke(CH.sessionSetupGet, { sessionId })
  },
  /** A report landed for `sessionId`: ask `getSetup` again. Returns unsubscribe. */
  onSetupChanged(cb: (sessionId: string) => void): () => void {
    const listener = (_evt: unknown, msg: { sessionId: string }): void => cb(msg.sessionId)
    ipcRenderer.on(CH.sessionSetupChanged, listener)
    return () => ipcRenderer.removeListener(CH.sessionSetupChanged, listener)
  },
  listHistory(sessionId: string, fileIndex: number): Promise<FileHistoryListResult> {
    return ipcRenderer.invoke(CH.fileHistoryList, { sessionId, fileIndex })
  },
  diff(versionId: string): Promise<FileHistoryDiffResult> {
    return ipcRenderer.invoke(CH.fileHistoryDiff, { versionId })
  },
  open(sessionId: string, fileIndex: number): Promise<void> {
    return ipcRenderer.invoke(CH.fileOpen, { sessionId, fileIndex })
  },
  restore(versionId: string): Promise<FileHistoryRestoreResult> {
    return ipcRenderer.invoke(CH.fileHistoryRestore, { versionId })
  }
}

export type ContextApi = typeof contextApi

// Drive and e2e profiles ONLY (`.claude/rules/run-app.md`): a fake phone view of a terminal, so a drive run
// can see the size handoff (spec 2026-11-25 §4). Exposed below only when the process runs the
// drive or e2e profile (`CLAUDE_WATCHER_PROFILE`, the exact match `resolveProfile` uses); main
// registers the channel in those profiles only (`registerDriveIpc.ts`). Guard:
// `tests/main/driveIpc.guard.test.ts`.
const driveApi = {
  /** The fake phone views `terminalId` at `cols`×`rows`; a null `terminalId` clears it. */
  fakePhoneView(terminalId: string | null, cols: number, rows: number): Promise<void> {
    const req: DriveFakePhoneViewRequest = { terminalId, cols, rows }
    return ipcRenderer.invoke(CH.driveFakePhoneView, req)
  }
}

export type DriveApi = typeof driveApi

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('pty', ptyApi)
    contextBridge.exposeInMainWorld('watch', watchApi)
    contextBridge.exposeInMainWorld('attention', attentionApi)
    contextBridge.exposeInMainWorld('settings', settingsApi)
    contextBridge.exposeInMainWorld('terminal', terminalApi)
    contextBridge.exposeInMainWorld('shell', shellApi)
    contextBridge.exposeInMainWorld('launch', launchApi)
    // Session templates — the templates CRUD bridge (templates:list/save/delete/set-favorite).
    contextBridge.exposeInMainWorld('templates', templatesApi)
    // Past sessions — the history bridge (list/forget/setTag/open via CH.pastSession*, and the
    // past-sessions:changed push).
    contextBridge.exposeInMainWorld('pastSessions', pastSessionsApi)
    // Phrase shortcuts — the shortcuts CRUD bridge (shortcuts:list/save/delete/set-favorite). The phrase
    // itself never crosses here: a matched chord posts it on the terminal's existing port.
    contextBridge.exposeInMainWorld('shortcuts', shortcutsApi)
    // Workspaces — the workspaces CRUD bridge (workspaces:list/save/delete/set-active).
    contextBridge.exposeInMainWorld('workspaces', workspacesApi)
    // Tags — the tag catalog CRUD bridge (tags:list/save/delete).
    contextBridge.exposeInMainWorld('tags', tagsApi)
    // Rules — the rule list bridge (rules:list/save/delete/move).
    contextBridge.exposeInMainWorld('rules', rulesApi)
    // Goals — the goals and tasks bridge (goals:* invokes + the goals:changed push).
    contextBridge.exposeInMainWorld('goals', goalsApi)
    // Memory — the memory items bridge (memory:* invokes + the memory:changed push).
    contextBridge.exposeInMainWorld('memory', memoryApi)
    contextBridge.exposeInMainWorld('telemetry', telemetryApi)
    // Story 4.2 (FR-14) — the quit-guard bridge (app:request-quit / quit:confirm / quit:cancel /
    // quit:guard-show subscription). The renderer reaches main ONLY via this typed bridge.
    contextBridge.exposeInMainWorld('quit', quitApi)
    // Terminal clipboard feature — the OS clipboard text bridge (clipboard:read-text /
    // clipboard:write-text). The renderer reaches Electron clipboard ONLY via this bridge.
    contextBridge.exposeInMainWorld('clipboard', clipboardApi)
    // Programmatic API — the bearer-token bridge (api:token-get / api:token-regenerate). Main
    // owns the token file; the Settings panel only reads and regenerates it through here.
    contextBridge.exposeInMainWorld('api', apiApi)
    // Custom themes — the theme bridge (themes:list / theme:reload / themes:open-folder / theme:applied).
    contextBridge.exposeInMainWorld('themes', themesApi)
    // External links and file paths (link:open-external / path:check / path:open).
    contextBridge.exposeInMainWorld('links', linksApi)
    // Server health — the hook/API listener state (server-health:get / server-health:changed).
    contextBridge.exposeInMainWorld('serverHealth', serverHealthApi)
    // Storage health — unreadable / unwritable store files (storage-health:get / :changed).
    contextBridge.exposeInMainWorld('storageHealth', storageHealthApi)
    // The phone remote — Settings → Phone (remote:state / :set-enabled / :pair-start / :revoke).
    contextBridge.exposeInMainWorld('remote', remoteApi)
    // Context — a session's loaded setup and its file history (session-setup:* / file-history:*).
    contextBridge.exposeInMainWorld('context', contextApi)
    // Drive and e2e profiles only: no other profile has the bridge, as none has the channel.
    if (
      process.env['CLAUDE_WATCHER_PROFILE'] === 'drive' ||
      process.env['CLAUDE_WATCHER_PROFILE'] === 'e2e'
    ) {
      contextBridge.exposeInMainWorld('drive', driveApi)
    }
  } catch (error) {
    console.error(error)
  }
} else {
  // DEAD PATH: contextIsolation is required for this app (Guardrail #5 — never
  // weakened), so this branch never runs in production. Kept only so the file is
  // valid without contextBridge. The assignments are typed against the `Window`
  // augment in index.d.ts, but in this branch `window` is the bare DOM lib type.
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.pty is in index.d.ts
  window.pty = ptyApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.watch is in index.d.ts
  window.watch = watchApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.attention is in index.d.ts
  window.attention = attentionApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.settings is in index.d.ts
  window.settings = settingsApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.terminal is in index.d.ts
  window.terminal = terminalApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.shell is in index.d.ts
  window.shell = shellApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.launch is in index.d.ts
  window.launch = launchApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.telemetry is in index.d.ts
  window.telemetry = telemetryApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.quit is in index.d.ts
  window.quit = quitApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.clipboard is in index.d.ts
  window.clipboard = clipboardApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.templates is in index.d.ts
  window.templates = templatesApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.pastSessions is in index.d.ts
  window.pastSessions = pastSessionsApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.shortcuts is in index.d.ts
  window.shortcuts = shortcutsApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.workspaces is in index.d.ts
  window.workspaces = workspacesApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.tags is in index.d.ts
  window.tags = tagsApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.rules is in index.d.ts
  window.rules = rulesApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.goals is in index.d.ts
  window.goals = goalsApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.memory is in index.d.ts
  window.memory = memoryApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.api is in index.d.ts
  window.api = apiApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.themes is in index.d.ts
  window.themes = themesApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.links is in index.d.ts
  window.links = linksApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.serverHealth is in index.d.ts
  window.serverHealth = serverHealthApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.storageHealth is in index.d.ts
  window.storageHealth = storageHealthApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.remote is in index.d.ts
  window.remote = remoteApi
  // @ts-ignore — dead branch (contextIsolation=false is forbidden); Window.context is in index.d.ts
  window.context = contextApi
}
