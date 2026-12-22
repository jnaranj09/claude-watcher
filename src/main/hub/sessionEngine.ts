import { CH } from '../../shared/ipc/contract'
import type {
  AttentionRaisedEvent,
  Channel,
  ReducerWatchEventsPayload,
  WatchEventsPayload
} from '../../shared/ipc/contract'
// Story 1.4 fix — validate-at-source for the watch:status connection-state push.
import { WatchStatusSchema } from '../../shared/schemas/watchDelta'
import { DEFAULT_SETTINGS } from '../../shared/schemas/settings'
// Story 6.2 — the reducer-storage Session type (parse-once contract): the spawn-time
// launch synthesis CONSTRUCTS a valid Session from main-owned values (minted uuid, picked
// cwd, pty pid) — it never re-runs SessionSchema over internal data.
import type { Session } from '../../shared/schemas/session'
import type { Tag } from '../../shared/schemas/tag'
import type { ApiSession } from '../../shared/schemas/api'
import { keepVisibleTags } from '../../shared/tags/tagScope'
// Story 2.2 — the KDE attention notifier (Electron Notification → libnotify), behind a DI
// seam. Fires 1:1 off the tracker's attention.raised; informational only (NO self-raise).
import { createAttentionNotifier } from '../kde/notifications'
// Attention reminders (spec 2026-09-10) — re-notify a session still blocked on you.
import { createAttentionReminders } from '../kde/attentionReminders'
// F1 (final-review fix wave) — the extracted, independently-tested `remind` callback body.
import { createReminderSink } from '../kde/reminderSink'
import { createNotificationActivate } from '../kde/notificationActivate'
// Story 2.3 — the tray + PAINTED-badge controller (behind a DI seam, mirrors the notifier) +
// the pure badge-count fn. The count = needs-you + idle, derived from the SAME reducer map +
// columnForStatus the board uses (single source of truth). Tray is badge + menu only (NO
// self-raise); never-crash if the tray/display is unavailable.
import { createTrayController } from '../kde/tray'
import { computeBadgeCount } from '../kde/badge'
// Story 1.4 — validate-at-source enrichment of the session.updated delta (extracted
// to its own module so it stays unit-testable without pulling electron/node-pty).
import { enrichDelta } from '../c9watch/enrichDelta'
// Story 3.3 (FR-1 amended) — the BOARD-SHIP membership gate (pure; reads only the event id +
// the launched-set predicate). Drops external/Konsole deltas at the ship chokepoint so the
// board shows ONLY app-launched sessions. Kept in its own pure module for unit coverage.
import { shouldEmitRaise, shouldShipToBoard } from '../c9watch/shipGate'
// The session reducer — the authoritative Map<id,Session> + typed session deltas.
// Story 6.4: the c9watch CLI feed is RETIRED; sessions are born at spawn
// (upsertLaunched, Story 6.2) and transitioned/removed by hooks + stop/exit
// (applyHookStatus, Stories 6.3/hook-ingest). The dir name `c9watch/` is historical.
import { createReducer, type Reducer } from '../c9watch/reducer'
// Story 1.2 — the column-transition tracker: consumes each reducer delta + the
// reduced map, emits attention.raised on a needs-you ENTRY edge (first observation
// suppressed), stamps time-entered-column, debounces flaps.
import { createAttentionTracker, type AttentionTracker } from '../c9watch/attention'
import type { SettingsStore } from '../persistence/settings'
import type { WorkspacesStore } from '../persistence/workspaces'
import type { PastSessionsStore } from '../persistence/pastSessions'
import type { LivePastSessions } from '../persistence/livePastSessions'
// Past sessions (D-3) — the PURE, unit-tested reason → history decision (archive writes the
// record via buildPastSessionRecord; delete removes any earlier one; a null store no-ops).
import { recordRemoval } from '../window/goalWiring'
import type { TagsStore } from '../persistence/tags'
import { staleTagEdits } from '../persistence/tagsIpc'
import { createRulesEngine, type RulesEngine } from '../rules/rulesEngine'
import type { RulesSnapshot } from '../rules/evaluateRules'
import { runDeltaPipeline } from '../rules/deltaPipeline'
import type { RemovalReason } from '../pty/launchRemoval'
import type { LaunchService } from '../pty/launchSession'
import type { LaunchedSet } from '../pty/launchedSet'
import type { SessionSetup } from '../mods/sessionSetup'
import { dropCardState, moveCardState } from '../window/cardState'
import { routeHookEnd, runRemoval } from '../window/memorySavePoints'
import type { GoalsStore } from '../persistence/goals'
import type { GoalTokens, Grant } from '../goals/mcp/goalTokens'
import type { Proposals } from '../goals/proposals'
import type { McpConfigs } from '../goals/mcp/mcpConfigFile'
import { appMcpRoutes, type McpEndpoint } from '../mcp/mcpEndpoint'
import type { MemoryMcp } from '../memory/memoryLaunch'
import type { FilesMcp } from '../files/filesMcp'
import type { SessionsMcp } from '../send/sessionsMcp'
import type { OfferStore, UploadStore } from '../files/types'
import type { MemoryActivityLog } from '../memory/memoryActivity'
import type { MemoryCommands } from '../memory/memoryCommands'
import type { Extractor } from '../memory/extract/extractor'
import type { MemoryStore } from '../memory/memoryStore'
import type { InputSource, TerminalManager } from '../pty/terminalManager'
import type { ShellCompanionRegistry } from '../pty/shellCompanion'
import type { ProcessSessionSource } from '../pty/claudeSessionFile'
import { applyApprovalKey } from '../pty/approvalKey'
import { applyInterruptKey } from '../pty/interruptKey'
import { createApiEventHub, type ApiSeam } from '../api/apiSeam'
import { projectApiSession } from '../api/apiSession'
// Hook-status feature — real-time session status from Claude Code lifecycle hooks.
// The hook server binds a localhost HTTP listener; hook events flow through the SAME
// handleDelta chokepoint as c9watch deltas (same enrich/column/tray treatment).
import { createHookServer } from '../hooks/hookServer'
import type { HookChannel } from '../hooks/hookChannel'
import type { HookSettingsFiles } from '../hooks/hookSettingsFile'
import { hookStatus } from '../hooks/hookStatus'
import { createTranscriptWatcher } from '../hooks/transcriptWatcher'
import { forgetSession, trackHookEvent, type SessionTrackingDeps } from '../hooks/sessionTracking'
// Session-rebind — claude can change its own session id mid-run (a `/clear` keeps the pty and
// the terminal, but fires SessionEnd for the old id and posts every later hook under a new
// one), and claude's agent view (←) moves the conversation into a background job. These
// decisions keep the card through both. [hooks/sessionRebind.ts]
import {
  claimByProcess,
  claimUnlessParked,
  cwdFallbackMayAdopt,
  findAdoptionTarget,
  isAgentListNotification,
  namedByShellPane,
  keepCardOnLiveSessionEnd,
  parkedAwayFromJob,
  type OrphanRegistry
} from '../hooks/sessionRebind'
// Name-sync — the store of names waiting to be pushed to claude on its next
// UserPromptSubmit hook POST (the only way to rename an already-running session).
import { createPendingTitles } from '../hooks/pendingTitles'
import { renameLaunched as renameLaunchedCard } from '../hooks/renameLaunched'
import { applyModPrompt } from '../hooks/modPromptOrigin'
// Name-sync — the read-back decision (claude is the authority on its own name). Pure + here
// rather than inline, so it is testable: nothing can import index.ts.
import { titleReadBackRename } from '../hooks/titleReadBack'
import type { ServerHealthState } from '../serverHealth'
import { sendLaunchCorrelated } from '../ipc/sendLaunchCorrelated'
import type { WindowPort } from './windowView'
import { createPermissionMetric } from './permissionMetric'

export interface LaunchBoardSeam {
  /** Story 6.2 — synthesize/refresh the instant card at spawn (upsertLaunched → handleDelta). */
  upsertLaunched(session: Session): void
  /** Workspaces — the live-session guard (spec W-6): true when the board has any card in
   *  `workspaceId`. Read-only scan of the reducer snapshot; no handleDelta involved. */
  hasSessionsInWorkspace(workspaceId: string): boolean
  /** Past sessions — is this id a live card on the board? Read-only. */
  hasSession(sessionId: string): boolean
  /** Memory — the live card for this id on the board, or undefined. Read-only; the
   *  memory tools and the extractor stamp what they save from it (memory/memoryLaunch.ts
   *  `liveSessionMeta`). */
  sessionOf(sessionId: string): Session | undefined
  /** Scripted sessions: is an AskUserQuestion prompt open on this live card? Read-only (the
   *  reducer's ST-2 check); an unknown id is false. The guarded send's `card()` reads it. */
  questionOpenFor(sessionId: string): boolean
  /** Story 6.3 removal, now with the exit's REASON (D-3): `archive` snapshots the card into the
   *  past-sessions store BEFORE it goes; `delete` drops any record. Idempotent either way. */
  removeLaunched(sessionId: string, reason: RemovalReason): void
  /** KEY-INTERRUPT — demote a session to idle because the operator pressed Escape, or Ctrl+C
   *  while it is Working (ST-4). Interrupting fires no hook and (when interrupted early) leaves
   *  no transcript trace, so the keystroke is the only evidence. `interruptDemotes` decides;
   *  anything else is a quiet no-op. */
  interruptLaunched(sessionId: string, data: string): void
  /** R4 — a key typed into a launched terminal: Enter/1/2 on an open permission prompt moves
   *  the card to Working (claude sends no hook on approval). Not while an AskUserQuestion is
   *  open (ST-2: its PostToolUse is the way out). Anything else is a no-op. `source` (default
   *  `desktop`) is the screen the key came from; it only labels `code=permission_answered_key`. */
  keyLaunched(sessionId: string, data: string, source?: InputSource): void
  /** Session-naming A2 — retitle an existing session (renameSession → handleDelta). Unknown id
   *  is a quiet no-op inside the reducer, so this never needs a caller-side existence check. */
  renameLaunched(sessionId: string, name: string): void
  /** Workspaces — move an existing card to another workspace (setWorkspace → handleDelta).
   *  Unknown session id is a quiet reducer no-op; the target workspace's EXISTENCE is checked by
   *  the caller (the IPC handler), not here — mirrors renameLaunched's no-existence-check shape. */
  setWorkspaceLaunched(sessionId: string, workspaceId: string): void
  /** Deterministic-attention — the operator viewed this session (markSeen → handleDelta).
   *  Only a YourTurn session demotes; everything else is a quiet reducer no-op. */
  seenLaunched(sessionId: string): void
  /** The workspace a card lives in, or undefined for an unknown id. Read-only; feeds the
   *  `goals:link-task` workspace check (boardWorkspaceOf.ts). */
  workspaceOf(sessionId: string): string | undefined
  /** Tags — replace a card's tags (setTags → handleDelta). The one caller outside this engine is
   *  `toggleLiveTag` (tags/tagToggle.ts), which already proved the tag it turns on exists and is
   *  visible to the card (`checkTagAttachable`). Unknown session id is a quiet reducer no-op.
   *  Never triggers rules (spec §2.4). */
  setTagsLaunched(sessionId: string, tagIds: readonly string[]): void
  /** Tags — the catalog changed (a tag deleted or re-scoped): strip every tag a card can no longer
   *  see (staleTagEdits → setTags → handleDelta), spec §1.4. */
  pruneTags(lookup: (tagId: string) => Pick<Tag, 'workspaceId'> | null): void
}

/** What the session engine reads from the app. Values index.ts assigns after app-ready are
 *  GETTERS, read at call time. */
export interface SessionEngineDeps {
  /** The launch the API seam hands out: the hub's `launchAndSpawn` (hub/sessionHub.ts). */
  requestLaunch: ApiSeam['requestLaunch']
  /** The attached window, or null: every push to the renderer goes through it (hub/windowView.ts). */
  window: () => WindowPort | null
  /** UX-13 — the operator is looking at this session on the desktop (the hub's
   *  `isViewingSession`). Gates the desktop POPUP and the desktop reminders, never the phone's. */
  isViewing: (sessionId: string) => boolean
  /** The operator is looking at this session on the desktop OR the phone (the hub's
   *  `isViewedAnywhere`, spec 2026-11-25 §1). Gates only the desktop alert SOUND. */
  isViewedAnywhere: (sessionId: string) => boolean
  /** The hook listener's port; the profile's (`hookContract.ts` PORT) when absent. Tests pass 0
   *  (an ephemeral port) and read the bound one from `onHookListening`. */
  hookPort?: number
  /** The hook listener is up, on this port (after `serverHealth.hookBound`). */
  onHookListening?: (port: number) => void
  /** The clock for the metric lines' `ts=` (state.md: inject now()). Date.now when absent. */
  now?: () => number
  /** A card for this id is live (index.ts; `sessionSetup.accept` decides the same). */
  isSessionLive: (sessionId: string) => boolean
  /** The app's hook channel (T-D13): the hook listener checks its tokens, and a card's token and
   *  `--settings` file follow it on `/clear` and go with it (cardState.ts). */
  hookChannel: HookChannel
  hookSettingsFiles: HookSettingsFiles
  launchedSet: LaunchedSet
  /** The bridge mod's latest report per session (app-global; Context reads it). */
  sessionSetup: SessionSetup
  livePastSessions: LivePastSessions
  orphanRegistry: OrphanRegistry
  processSessions: ProcessSessionSource
  serverHealth: ServerHealthState
  getLaunchService: () => LaunchService | null
  getTerminalManager: () => TerminalManager | null
  getShellCompanions: () => ShellCompanionRegistry | null
  getSettingsStore: () => SettingsStore | null
  getTagsStore: () => TagsStore | null
  getPastSessionsStore: () => PastSessionsStore | null
  requireWorkspacesStore: () => WorkspacesStore
  rulesSnapshot: () => RulesSnapshot
  apiLog: (message: string) => void
  /** Goals (spec 2026-10-19): the task links, MCP tokens, planner proposals and config files that
   *  follow a card, and the MCP endpoint the hook listener serves (app-global). */
  getGoalsStore: () => GoalsStore | null
  goalMcp: {
    tokens: GoalTokens
    proposals: Proposals
    configs: McpConfigs
    endpoint: McpEndpoint<Grant>
  }
  /** Memory (spec 2026-11-11): the memory server's tokens, config files, endpoint and the
   *  `watcher-memory` mod's recall and routes (the hook listener serves the endpoint and the
   *  routes), the activity record, and the store (null while memory is off), all of which follow a
   *  card on `/clear`. */
  memoryMcp: MemoryMcp
  memoryActivity: MemoryActivityLog
  getMemoryStore: () => MemoryStore | null
  getMemoryCommands: () => MemoryCommands | null
  /** Saving memory from sessions (memory phase 2): a launched session's `Stop` or `StopFailure`,
   *  its end (archive, `/clear`) and its delete reach it here (`memorySavePoints.ts`); its save
   *  follows a `/clear`. */
  extractor: Pick<Extractor, 'stop' | 'stopFailed' | 'ended' | 'forget' | 'rebind'>
  /** The files server (spec 2026-11-27 file transfer, `send_to_phone`): the hook listener serves
   *  its endpoint, and its token and config file follow a card on `/clear`. Absent = no files
   *  server. */
  filesMcp?: FilesMcp
  /** The file transfer's stores, which follow a card with the files server's token (cardState.ts).
   *  Both given with `filesMcp` or none; absent = nothing of the files state follows a card. */
  filesStores?: {
    offers: Pick<OfferStore, 'rebind' | 'drop'>
    uploads: Pick<UploadStore, 'rebind'>
  }
  /** The sessions server (spec 2026-12-21 scripted sessions, `send_to_session`): the hook listener
   *  serves its endpoint, and its token and config file follow a card on `/clear` and go with it.
   *  Absent = no sessions server. */
  sessionsMcp?: SessionsMcp
}

/** One desktop reminder, as the phone feed gets it (spec 2026-12-15-phone-reminders-design.md):
 *  the session's name, its pending tool and how long it has waited. Never its path or the tool's
 *  detail: the phone shows only what its first alert shows. Main-internal, not an IPC type. */
export interface PhoneReminder {
  id: string
  sessionName: string
  pendingToolName?: string
  waitedMs: number
}

/** The parts the engine built, for the hub (hub/sessionHub.ts) to hand out. */
export interface SessionEngine {
  board: LaunchBoardSeam
  api: ApiSeam
  reducer: Reducer
  tracker: AttentionTracker
  rulesEngine: RulesEngine
  /** The remote server's feeds (spec 2026-11-25 §7): every board event the window also gets
   *  (`session.updated` / `session.removed`, enriched, launched sessions only), and every launched
   *  session's `attention.raised` and every desktop reminder of it (`onReminded`; no viewing rule
   *  here: the phone applies its own). A throwing subscriber is contained. Each returns its
   *  unsubscribe. */
  onBoardEvent(cb: (payload: WatchEventsPayload) => void): () => void
  onRaised(cb: (event: AttentionRaisedEvent) => void): () => void
  onReminded(cb: (event: PhoneReminder) => void): () => void
  /** The phone Chat view's change signal (spec 2026-12-16 D32): a session's transcript grew. Fed
   *  once per tail drain that read bytes (and once at attach when the file already has bytes);
   *  never content. A throwing subscriber is contained like the feeds above. */
  onTranscriptGrow(cb: (sessionId: string) => void): () => void
  /** Whether this session's transcript has grown since its tail attached (at least one byte read,
   *  or bytes there at attach). Cleared on its `session.removed`. */
  transcriptGrown(sessionId: string): boolean
  /** A window was attached: send it the cold-load-complete signal (Story 5.3). */
  windowAttached(): void
  /** Stop timers, the tray, the API subscribers, the hook listener and the transcript tails.
   *  Idempotent. */
  dispose(): void
}

// Story 6.4 — the NATIVE SESSION ENGINE, built ONCE by the SessionHub at app-ready and kept until
// quit (spec 2026-11-25 §1; it was built per window before the hub). The
// engine is: the reducer + tracker + tray + notifier + reminders + rules below, the hook server
// (status transitions), the Story-6.2 spawn-time launch synthesis (instant card), and the
// Story-6.3 stop/exit removal. Smoke mode builds no hub, so no engine (index.ts).
export function createSessionEngine(deps: SessionEngineDeps): SessionEngine {
  const {
    window: windowPort,
    isViewing,
    isViewedAnywhere,
    hookPort,
    onHookListening,
    now = Date.now,
    isSessionLive,
    hookChannel,
    hookSettingsFiles,
    launchedSet,
    sessionSetup,
    livePastSessions,
    orphanRegistry,
    processSessions,
    serverHealth,
    getLaunchService,
    getTerminalManager,
    getShellCompanions,
    getSettingsStore,
    getTagsStore,
    getPastSessionsStore,
    rulesSnapshot,
    apiLog,
    getGoalsStore,
    goalMcp,
    memoryMcp,
    memoryActivity,
    getMemoryStore,
    getMemoryCommands,
    extractor,
    filesMcp,
    filesStores,
    sessionsMcp
  } = deps

  /** Set by `dispose` (quit): from then on no delta is handled and every board write is a no-op. */
  let disposed = false

  /** The attached window as a push target: a send with no window, or a destroyed one, is dropped. */
  const windowSink = {
    send: (channel: Channel, payload: unknown): void => {
      const port = windowPort()
      if (port !== null && !port.isDestroyed()) port.send(channel, payload)
    },
    isDestroyed: (): boolean => {
      const port = windowPort()
      return port === null || port.isDestroyed()
    }
  }

  // Programmatic API — the event hub, declared FIRST because `handleDelta` (below) closes over it.
  // The binding must exist before that function is DEFINED, not merely before it runs: today the
  // engine is built before the first delta arrives, but that is an accident of ordering, not a
  // guarantee, and a temporal-dead-zone capture would throw inside the one chokepoint every delta
  // passes through.
  const apiHub = createApiEventHub(apiLog)

  const reducer = createReducer({
    now: () => Date.now(),
    // never-log-the-parsed-value: PATH + CODE only (Critical Guardrail #6).
    log: (err) => console.warn(`[c9watch][feed] dropped line path=${err.path} code=${err.code}`)
  })
  // Story 4.2 (FR-14) — the quit handler reads reducer.snapshotMap() for the liveness compute
  // through the hub (`hub.reducer`).
  // Story 1.2 — the column tracker (same lifetime as the reducer). It reads the reducer's
  // already-validated deltas + map (parse-once; never re-parses) and produces the
  // entry-transition attention.raised events. Injected now() for determinism (the default
  // Date.now in production). The telemetry IPC handler reads columnOf/enteredColumnAt through the
  // hub (`hub.tracker`).
  const tracker = createAttentionTracker({ now: () => Date.now() })
  // `code=permission_requested` (spec 2026-11-25 §1, Goal 1): once per entry into NeedsPermission.
  const permissionMetric = createPermissionMetric((line) => console.log(line), now)
  // Story 2.2 — the notifier (same lifetime as the reducer/tracker). It
  // fires a KDE notification 1:1 off the tracker's attention.raised (no extra debounce — the
  // tracker's per-session ~700ms emission debounce is the sole storm-suppression authority).
  // A click raises the window and opens the session (UX-12 / R29, notificationActivate.ts).
  // `settings.notificationsEnabled` off = no popup (UX-13); read live on every alert.
  const notifier = createAttentionNotifier({
    onActivate: createNotificationActivate({
      isDestroyed: windowSink.isDestroyed,
      // No window attached: nothing to raise (the click still opens nothing, as with a closed one).
      raise: () => windowPort()?.raise(),
      send: (payload) => windowSink.send(CH.attentionActivate, payload),
      log: (message) => console.warn(message)
    }),
    enabled: () => (getSettingsStore()?.get() ?? DEFAULT_SETTINGS).notificationsEnabled,
    // never-log-the-parsed-value: id + code only, never a session value (Guardrail #6).
    log: (message) => console.warn(message)
  })
  // Story 2.3 — the tray controller (same lifetime as the reducer/tracker/notifier). Default DI seams = the real Electron Tray + nativeImage painter; a headless box
  // (Tray unsupported / paint throws) degrades to a working no-op (never-crash, AC-8). It paints
  // the live needs-you+idle count; NO click-to-summon (badge + menu only — AC-4); minimal Quit
  // menu (basic app.quit(), NO Epic-4 Quit-guard, NO Story-2.4 sound toggle — AC-5).
  const tray = createTrayController({
    // never-log-the-value: a `code=` ONLY, never a session value (Guardrail #6).
    log: (message) => console.warn(message)
  })
  // Attention reminders (spec 2026-09-10) — while a LAUNCHED session stays blocked on a
  // permission prompt or a question, re-notify up to `reminderCount` times with doubling gaps.
  // Fed every delta from handleDelta below; disposed in `dispose`. Settings are read
  // live, so a change in the Settings panel applies without a restart.
  const reminders = createAttentionReminders({
    getSettings: () => getSettingsStore()?.get() ?? DEFAULT_SETTINGS,
    getSession: (id) => reducer.snapshotMap().get(id),
    // F1 (final-review fix wave) — extracted to reminderSink.ts so the launched gate, the
    // ReminderInput shape and the validate-at-source send are exercised by a real test instead
    // of a copy of this body living only in the pipeline test's fixture.
    remind: createReminderSink({
      isLaunched: (id) => launchedSet.has(id),
      isViewing,
      notifier,
      send: (payload) => windowSink.send(CH.attentionReminder, payload),
      // The phone's reminder feed: name, tool and wait only (never the path or the tool detail).
      toPhone: (session, { waitedMs }) =>
        fanOut(remindedListeners, {
          id: session.id,
          sessionName: session.sessionName,
          waitedMs,
          ...(session.pendingToolName !== undefined
            ? { pendingToolName: session.pendingToolName }
            : {})
        }),
      isDestroyed: windowSink.isDestroyed,
      // never-log-the-parsed-value: id + code only.
      log: (message) => console.error(message)
    }),
    // never-log-the-parsed-value: id + code only.
    log: (message) => console.warn(message)
  })
  // Rules (spec §2) — one engine, the same lifetime as the reducer (§2.6). It
  // reads the column edge from the tracker (handleDelta passes before/after via runDeltaPipeline)
  // and writes tags back through the same handleDelta chokepoint (setTags → handleDelta), so a
  // rule's tag write ships as its OWN LATER session.updated, never bundled into the delta that
  // triggered it. `handleDelta` is a hoisted `function` declaration (below), so referencing it here
  // — before its textual position — is safe: this callback only ever RUNS once a rule actually
  // fires, well after createSessionEngine's synchronous body (and handleDelta's declaration) ran.
  const rulesEngine = createRulesEngine({
    getRules: rulesSnapshot,
    getSession: (id) => reducer.snapshotMap().get(id),
    columnOf: (id) => tracker.columnOf(id),
    enteredColumnAt: (id) => tracker.enteredColumnAt(id),
    setTags: (sessionId, tagIds) => {
      reducer.setTags(sessionId, tagIds).forEach(handleDelta)
    },
    // never-log-the-parsed-value: id + code only.
    log: (message) => console.warn(message)
  })
  // Hook-status feature — extract the onDelta body into a named handleDelta so that
  // hook deltas can route through the SAME chokepoint (same enrich/column/tray/attention
  // treatment). The spec requires this extraction: hook events call
  // reducer.applyHookStatus(...).forEach(handleDelta) — same path, no new channel.
  // The transcript tail (see demoteOnInterrupt below). Declared BEFORE handleDelta, which closes
  // over it through `tracking` — the same temporal-dead-zone reason as `apiHub` above. Disposed in
  // `dispose`, so no fs watch outlives the engine (R13).
  const transcriptWatcher = createTranscriptWatcher({
    onSignal: (sessionId) => {
      demoteOnInterrupt(sessionId, 'transcript_interrupt')
    },
    onGrow: (sessionId) => {
      if (disposed) return
      grown.add(sessionId)
      fanOut(growListeners, sessionId)
    }
  })
  const tracking: SessionTrackingDeps = {
    watcher: transcriptWatcher,
    log: (line) => console.log(line),
    warn: (line) => console.warn(line)
  }

  // The remote server's feeds (see `SessionEngine.onBoardEvent`). A subscriber that throws is
  // contained by code only: one bad phone socket must never break the board.
  const boardListeners = new Set<(payload: WatchEventsPayload) => void>()
  const raisedListeners = new Set<(event: AttentionRaisedEvent) => void>()
  const remindedListeners = new Set<(event: PhoneReminder) => void>()
  const growListeners = new Set<(sessionId: string) => void>()
  /** Session ids whose transcript grew (`transcriptGrown`). Keyed by id, so a `/clear` rebind's
   *  `session.removed` of the OLD id never touches the new id's entry. */
  const grown = new Set<string>()
  function fanOut<T>(listeners: ReadonlySet<(value: T) => void>, value: T): void {
    for (const listener of [...listeners]) {
      try {
        listener(value)
      } catch {
        console.warn('[claude-watcher][hub] code=feed_subscriber_threw')
      }
    }
  }

  function handleDelta(delta: ReducerWatchEventsPayload): void {
    // After `dispose` nothing is handled: no tray, no timers, no pushes.
    if (disposed) return
    // A removed session's tail is dead weight — drop them here, the one
    // chokepoint EVERY removal passes through (hook SessionEnd, in-app Stop, pty exit, and the
    // old id of a `/clear` rebind, which adoptCard removes directly).
    if (delta.event.type === 'session.removed') {
      forgetSession(delta.event.id, tracking)
      grown.delete(delta.event.id)
      livePastSessions.onRemoved(delta.event.id)
    } else if (delta.event.type === 'session.updated' && launchedSet.has(delta.event.id)) {
      const session = reducer.snapshotMap().get(delta.event.id)
      if (session !== undefined) livePastSessions.onSession(session)
    }
    permissionMetric.onDelta(delta)
    // The whole pipeline runs with or without a window (the hub outlives it); only the pushes to
    // the renderer go through `windowSink`, which drops them while no window is attached.
    // Rules (spec §2.2) — runDeltaPipeline (rules/deltaPipeline.ts) owns the column-edge order
    // the rules engine depends on: read `tracker.columnOf(id)` BEFORE `tracker.onDelta` sees this
    // delta, let the tracker see it (mutates its column map, returns any attention.raised for the
    // edge), read the column AFTER, `ship` the delta (unchanged Story-1.2..3.3 behavior below),
    // and ONLY THEN run the rules engine's afterDelta — pinned by deltaPipeline.test.ts, since
    // index.ts itself is not importable by any test.
    runDeltaPipeline(delta, {
      columnOf: (id) => tracker.columnOf(id),
      onTrackerDelta: (d) => tracker.onDelta(d, reducer.snapshotMap()),
      ship: (raisedEvents) => {
        // Attention reminders — start / keep / cancel this session's reminder series off the SAME
        // delta (every status change and removal passes through here). Never throws.
        reminders.onDelta(delta)
        // Story 2.3 — recompute the tray badge off the POST-delta reducer map on the SAME tick,
        // for EVERY delta type (session.updated can raise/lower the count via a column change;
        // session.removed lowers it when the removed session was in needs-you). The badge counts
        // needs-you ONLY (Jose 2026-06-19 / UX-DR3) — idle/working never count. Recompute-from-
        // truth (cheap, can't drift) rather than incrementally diff; the controller no-ops when
        // the count is unchanged. Derives from the SAME snapshotMap + columnForStatus the board
        // uses (single source of truth, AC-3). Never throws (never-crash, AC-8).
        // Story 3.3 — narrow the count to LAUNCHED sessions only (the SAME membership source as
        // the board + attention): an external needs-you session never bumps the tray badge (AC-3).
        tray.setCount(computeBadgeCount(reducer.snapshotMap(), (id) => launchedSet.has(id)))
        const outbound = enrichDelta(delta, tracker, reducer.snapshotMap())
        // A `session.updated` whose enrichment failed validate-at-source is DROPPED (the
        // enricher logged it by path+code) — we do not ship a half-formed delta. A
        // `session.removed` (no enrichment) and a passed `session.updated` send as-is —
        // epoch-framed on the SAME CH.watchEvents channel (const, never a string literal).
        // Story 3.3 (FR-1 amended) — the BOARD-SHIP membership gate: ship ONLY launched-set
        // members. An external/Konsole session's delta is NOT sent, so the renderer board store
        // never learns of it and it never becomes a card (AC-2). The gate keys on the stable
        // `id` (NEVER pid). `session.removed` is INSIDE the gate by design: if its id is in the
        // set, the removed delta DOES ship so the card vanishes (edge case (a) — no stranded
        // stale card); if its id was never launched, there was no card to remove anyway.
        if (outbound !== null && shouldShipToBoard(outbound.event, (id) => launchedSet.has(id))) {
          windowSink.send(CH.watchEvents, outbound)
          fanOut(boardListeners, outbound)
          // Programmatic API — fan the SAME gated, enriched delta out to any open SSE stream, from
          // inside the same `if` so the two consumers cannot diverge: a session the board never
          // shows (an external, non-app-launched one) never reaches an API client either. The type
          // check is the narrowing to `ApiSessionEvent` — `attention.raised` is an ALERT and is
          // deliberately not on the wire (the status change that raised it rides the
          // `session.updated` the client already gets). The hub never throws (it contains a
          // subscriber that does), so this cannot break the delta path.
          if (
            outbound.event.type === 'session.updated' ||
            outbound.event.type === 'session.removed'
          ) {
            apiHub.emit(outbound.event)
          }
        }
        // Then any attention.raised for the SAME edge, framed with the SAME epoch.
        // `windowSink` re-checks the window per send: a late event after close is a no-op.
        // Story 3.3 — the ATTENTION emission gate at the SOURCE: only a LAUNCHED session's raise
        // is emitted. Gating BOTH the renderer SEND and notifier.notify() here narrows EVERY
        // attention consumer from ONE place — the renderer never receives an external raise so
        // the SOUND (useAttentionSound, rides CH.watchEvents) and any rail SOURCE (Story 3.4)
        // auto-narrow, and the JUMP-TO-CARD (CH.attentionActivate, pushed from the notifier's
        // onActivate) cannot fire because no notification is ever created. Do NOT add a redundant
        // filter inside any renderer consumer (it would be a second, drift-prone source). The
        // Story-1.2 tracker still COMPUTES attention.raised above (raisedEvents) — only EMISSION
        // is gated here, never the computation, and the frozen AttentionEvent union is NOT
        // reshaped.
        for (const raised of raisedEvents) {
          const isLaunched = (id: string): boolean => launchedSet.has(id)
          // The phone's alert feed: every launched raise. Its own skip rule (the phone viewing the
          // session) lives in the remote session, not here.
          if (isLaunched(raised.id)) fanOut(raisedListeners, raised)
          // UX-13 — the desktop SOUND rides this push, and it is also silent for the session the
          // operator works on the PHONE (`isViewedAnywhere`, spec 2026-11-25 §1).
          if (shouldEmitRaise(raised.id, isLaunched, isViewedAnywhere)) {
            windowSink.send(CH.watchEvents, { epoch: delta.epoch, event: raised })
          }
          // Story 2.2 — fire the KDE notification 1:1 off this SAME attention.raised (the
          // raisedEvents array is already debounced by the tracker; add NO second debounce). The
          // POPUP keeps the desktop rule only: no popup for the session the operator is looking at
          // on the desktop. The notifier never throws (never-crash) and only ever sees the
          // tracker's needs-you-entry output, so it never fires on session.updated/removed (AC-2).
          if (shouldEmitRaise(raised.id, isLaunched, isViewing)) notifier.notify(raised)
        }
      },
      afterRules: ({ before, after }) => {
        // Rules (spec §2.2) — LAST, after this delta shipped: a rule's tag change goes out as
        // its own session.updated BEHIND the status one, so the renderer sees status first, then
        // tags. That tag delta re-enters here with before === after and runs nothing (T-3: no
        // loops).
        rulesEngine.afterDelta(delta, before, after)
      }
    })
  }

  // Story 6.2 — expose the upsertLaunched → handleDelta path to the app-global
  // terminal:open handler (the instant-card synthesis at spawn). The synthesized delta flows
  // through the SAME chokepoint as every c9watch/hook delta — tracker (stamps the `working`
  // column for `Connecting`), tray, enrich (EnrichedSessionUpdatedSchema — sessionName/
  // projectPath/pid all present by construction), ship gate (the id is already in the
  // launched-set — mintSpawn added it BEFORE this runs).
  // Name-sync — names waiting to be pushed to claude, keyed by session id. Kept beside the reducer
  // and the hook server: a pending rename belongs to the board that owns that session. Written by
  // `renameLaunched`, read-and-cleared by the hook server's response builder.
  const pendingTitles = createPendingTitles()

  /** What follows a card on `/clear` and goes with it (cardState.ts). */
  const cardStateDeps = (): Parameters<typeof moveCardState>[0] => ({
    pendingTitles,
    sessionSetup,
    hookChannel,
    hookSettingsFiles,
    goals: getGoalsStore(),
    tokens: goalMcp.tokens,
    proposals: goalMcp.proposals,
    mcpConfigs: goalMcp.configs,
    memoryTokens: memoryMcp.tokens,
    memoryConfigs: memoryMcp.configs,
    memoryActivity,
    memoryRecall: memoryMcp.recall,
    memoryStore: getMemoryStore(),
    memoryCommands: getMemoryCommands(),
    memoryExtract: extractor,
    ...(filesMcp === undefined || filesStores === undefined
      ? {}
      : { files: { tokens: filesMcp.tokens, configs: filesMcp.configs, ...filesStores } }),
    ...(sessionsMcp === undefined
      ? {}
      : { sessions: { tokens: sessionsMcp.tokens, configs: sessionsMcp.configs } }),
    log: (line) => console.warn(line)
  })

  /** D-3 — the ONE removal chokepoint. Reads the card BEFORE the reducer drops
   *  it, then hands the reason → history decision to the PURE, unit-tested
   *  `recordRemoval` (goalWiring.ts, over `applyRemovalReason` in pastSessionRecord.ts):
   *  `archive` snapshots it into the past-sessions store (a card that already left is a quiet
   *  no-op — no record, no log); `delete` drops any record for the id instead. Rides the SAME hook-removal reducer path as Story 6.3
   *  (applyHookStatus removed → handleDelta), so the card-removal delta is unchanged — only the
   *  store side-effect is new. Memory's save point (an archive ends the session's save, a
   *  delete forgets it) runs after the record and while the card is still on the board, once
   *  per card exit; the order is `runRemoval`'s (memorySavePoints.ts). */
  function removeLaunchedSession(sessionId: string, reason: RemovalReason): void {
    const stored = reducer.snapshotMap().get(sessionId)
    runRemoval({
      sessionId,
      reason,
      onBoard: stored !== undefined,
      extractor,
      log: (line) => console.warn(line),
      recordRemoval: () =>
        recordRemoval(
          {
            pastSessions: getPastSessionsStore(),
            tokens: goalMcp.tokens,
            // Scripted sessions: read off the launch override, the durable truth (a sessions
            // token exists only while the hook port is ours, so it cannot stand for the flag).
            couldSend: (id) => getLaunchService()?.canSendFor(id) === true,
            now: Date.now
          },
          reason,
          sessionId,
          stored
        ),
      // A removed card can have no pending rename to push, no setup to show, no live MCP token
      // and no memory activity (its memory items stay).
      dropCardState: () => dropCardState(cardStateDeps(), sessionId),
      removeFromBoard: () =>
        reducer.applyHookStatus(sessionId, { kind: 'removed' }).forEach(handleDelta)
    })
  }

  const liveBoard: LaunchBoardSeam = {
    upsertLaunched: (session) => {
      reducer.upsertLaunched(session).forEach(handleDelta)
    },
    hasSessionsInWorkspace: (workspaceId) => {
      for (const session of reducer.snapshotMap().values()) {
        if (session.workspaceId === workspaceId) return true
      }
      return false
    },
    hasSession: (sessionId) => reducer.snapshotMap().has(sessionId),
    sessionOf: (sessionId) => reducer.snapshotMap().get(sessionId),
    questionOpenFor: (sessionId) => reducer.questionOpen(sessionId),
    // Story 6.3 — the fast stop/exit removal rides the HOOK-REMOVAL reducer path (REUSE,
    // not a new reducer API): applyHookStatus(id, removed) deletes the session + emits
    // `session.removed`, and the delta takes the SAME handleDelta chokepoint (tracker →
    // tray → ship gate; the launched-set membership is never revoked, so the removed delta
    // passes the gate and the card vanishes). Idempotent: an already-removed / never-
    // synthesized id emits [] SILENTLY (the reducer's removed-path treats unknown-id as
    // the applyStop-style already-gone no-op), so the belt-and-suspenders SessionEnd hook
    // arriving later is quiet.
    removeLaunched: (sessionId, reason) => removeLaunchedSession(sessionId, reason),
    // KEY-INTERRUPT — the operator pressed Escape (or Ctrl+C on a Working card, ST-4), so
    // claude stopped and is sitting at its prompt. Rides the SAME applyHookStatus →
    // handleDelta chokepoint as every other status change. `interruptDemotes` guards on an
    // ACTUAL change (`applyInterruptKey`), so a stray Escape (closing a menu in an idle session) or a Ctrl+C at an
    // idle prompt emits nothing.
    interruptLaunched: (sessionId, data) => {
      applyInterruptKey(reducer.snapshotMap().get(sessionId)?.status, data, () => {
        demoteOnInterrupt(sessionId, 'interrupt_key')
      })
    },
    // `source` names the screen the key came from (a window sink: `desktop`; a remote sink:
    // `phone`), so the metric line can tell them apart (spec 2026-11-25 §1).
    keyLaunched: (sessionId, data, source = 'desktop') => {
      applyApprovalKey(
        reducer.snapshotMap().get(sessionId)?.status,
        data,
        (change) => reducer.applyHookStatus(sessionId, change),
        () => {
          console.log(
            `[claude-watcher][hooks] code=permission_answered_key session=${sessionId} source=${source} ts=${new Date(now()).toISOString()}`
          )
        }
      ).forEach(handleDelta)
    },
    // Session-naming A2 — the rename takes the SAME handleDelta chokepoint as every other delta
    // (tracker → tray → enrich → ship gate), so the retitled card reaches the renderer as an
    // ordinary `session.updated`. The tracker does NOT re-stamp `enteredColumnAt` here because the
    // status is unchanged (attention.ts stamps on a COLUMN change only) — the board keeps its
    // order, which is the behavior confirmed during A1 planning.
    // Name-sync — claude is renamed by ANSWERING its next `UserPromptSubmit` POST with this name,
    // pushed once by the hook server, then cleared. Queued only when the card exists (R17).
    renameLaunched: (sessionId, name) => {
      renameLaunchedCard({ reducer, pendingTitles, handleDelta }, sessionId, name)
    },
    // Workspaces — same handleDelta chokepoint as every other seam action; the moved card
    // reaches the renderer as an ordinary `session.updated`. The target workspace's existence is
    // the CALLER's job (the IPC handler below) — this seam trusts it was already checked, exactly
    // like renameLaunched trusts the name was already validated.
    setWorkspaceLaunched: (sessionId, workspaceId) => {
      const stored = reducer.snapshotMap().get(sessionId)
      // T-9 — a workspace's own tags do not exist outside it; global tags travel with the card.
      // Computed HERE (the reducer stays store-free) and applied in the SAME delta as the move.
      const tagIds =
        stored === undefined
          ? []
          : keepVisibleTags(stored.tagIds, workspaceId, (id) => getTagsStore()?.get(id) ?? null)
      const moved = reducer.setWorkspace(sessionId, workspaceId, tagIds)
      moved.forEach(handleDelta)
      // Rules (spec §5) — the new workspace's time rules count from the move; the old ones stop.
      if (moved.length > 0) rulesEngine.onWorkspaceMoved(sessionId)
    },
    seenLaunched: (sessionId) => {
      reducer.markSeen(sessionId).forEach(handleDelta)
    },
    workspaceOf: (sessionId) => reducer.snapshotMap().get(sessionId)?.workspaceId,
    setTagsLaunched: (sessionId, tagIds) => {
      reducer.setTags(sessionId, tagIds).forEach(handleDelta)
    },
    pruneTags: (lookup) => {
      for (const edit of staleTagEdits(reducer.snapshotMap().values(), lookup)) {
        reducer.setTags(edit.sessionId, edit.tagIds).forEach(handleDelta)
      }
    }
  }

  /** The board the hub hands out: reads always answer; after `dispose` every write is a quiet
   *  no-op, so nothing reaches a reducer whose engine is gone. */
  const board: LaunchBoardSeam = {
    ...liveBoard,
    upsertLaunched: (session) => {
      if (!disposed) liveBoard.upsertLaunched(session)
    },
    removeLaunched: (sessionId, reason) => {
      if (!disposed) liveBoard.removeLaunched(sessionId, reason)
    },
    interruptLaunched: (sessionId, data) => {
      if (!disposed) liveBoard.interruptLaunched(sessionId, data)
    },
    keyLaunched: (sessionId, data, source) => {
      if (!disposed) liveBoard.keyLaunched(sessionId, data, source)
    },
    renameLaunched: (sessionId, name) => {
      if (!disposed) liveBoard.renameLaunched(sessionId, name)
    },
    setWorkspaceLaunched: (sessionId, workspaceId) => {
      if (!disposed) liveBoard.setWorkspaceLaunched(sessionId, workspaceId)
    },
    seenLaunched: (sessionId) => {
      if (!disposed) liveBoard.seenLaunched(sessionId)
    },
    setTagsLaunched: (sessionId, tagIds) => {
      if (!disposed) liveBoard.setTagsLaunched(sessionId, tagIds)
    },
    pruneTags: (lookup) => {
      if (!disposed) liveBoard.pruneTags(lookup)
    }
  }

  // Programmatic API — the seam, built right after the board seam because it is
  // the same stage of the same pipeline exposed sideways: the same reducer map, the same
  // launched-set membership gate, the same tracker column, and the same launch service the
  // `+ New session` popover uses. A card an HTTP client made is indistinguishable from one the
  // operator made, and the API can neither invent session truth nor reach past this seam.
  const api: ApiSeam = {
    listSessions: () => {
      const out: ApiSession[] = []
      for (const session of reducer.snapshotMap().values()) {
        // The SAME membership gate the board ship uses — an external session is not listable.
        if (!launchedSet.has(session.id)) continue
        const projected = projectApiSession(session, tracker, apiLog)
        // null = not placed in a column yet (benign, the next delta fixes it) or a strict-parse
        // rejection (projectApiSession logged the code). Either way it is not on the wire.
        if (projected !== null) out.push(projected)
      }
      return out
    },
    getSession: (id) => {
      const session = reducer.snapshotMap().get(id)
      if (session === undefined || !launchedSet.has(id)) return null
      return projectApiSession(session, tracker, apiLog)
    },
    onEvent: (cb) => apiHub.onEvent(cb),
    // A launch is the hub's `launchAndSpawn` (hub/sessionHub.ts): main registers the recipe, spawns
    // the pty and synthesizes the card itself, then asks the renderer to register the terminal
    // hidden. A start from goal tasks (`goals:start-sessions`), a planner (`goals:plan`) and an
    // accepted proposal (`goals:decide-proposal`, all registerStoreIpc.ts) launch there too.
    requestLaunch: deps.requestLaunch,
    // The bind lands when `launchAndSpawn` mints, before it returns, so this resolves at once. A
    // missing launch service rejects with the SAME error the timeout uses, so the command answers 504 either way
    // rather than leaking a second failure mode a caller cannot act on.
    awaitSessionId: (terminalId, timeoutMs) => {
      const launchService = getLaunchService()
      if (launchService === null) return Promise.reject(new Error('spawn_timeout'))
      return launchService.awaitBinding(terminalId, timeoutMs)
    }
  }

  // Hook-status feature — start the localhost HTTP hook listener. Hook events route through
  // handleDelta (same chokepoint as c9watch deltas). onHookEvent maps the event name to a
  // HookStatusChange and dispatches applyHookStatus → handleDelta.
  // Session-rebind PART 2 — re-key the card from an orphaned launch's OLD session id
  // to the NEW one claude now reports. Returns true when the card was adopted (the caller then
  // applies the incoming status against the new id as normal).
  //
  // ORDER IS LOAD-BEARING: create the new card and re-bind BEFORE dropping the old one. A live
  // launched terminal with no card is exactly what the renderer renders as "Starting"
  // (boardStore `selectStartingTerminals`) — the symptom this whole change exists to kill — so
  // the terminal must never be card-less, not even for one delta.
  //
  // The old id is deliberately LEFT in the launched-set: the set has no delete, membership is a
  // per-run board-eligibility gate, and the old card is gone anyway (a stale member gates nothing).
  function adoptOrphanedCard(cwd: string, newSessionId: string, cwdMayAdopt: boolean): boolean {
    const launchService = getLaunchService()
    const terminalManager = getTerminalManager()
    if (launchService === null || terminalManager === null) return false
    const service = launchService
    const terminals = terminalManager
    // SEC-1: a non-UUID id is refused before either proof (findAdoptionTarget). PART 2b first —
    // the EXACT proof: claude's own record says which launched pty now runs this id. Needs no
    // orphan record, so it also rescues a card whose SessionEnd came late, never came, or came
    // longer than the heuristic's window ago. Fallback — the cwd + single-match + alive + window
    // heuristic (a claude without records); never for a Notification (`cwdMayAdopt`) and never
    // for an orphan whose terminal is parked in the agent view (`claimUnlessParked`).
    const target = findAdoptionTarget(
      newSessionId,
      {
        byProcess: () =>
          claimByProcess(newSessionId, service.bindings(), terminals, processSessions),
        byOrphan: () =>
          cwdMayAdopt
            ? claimUnlessParked(orphanRegistry.claim(cwd, Date.now(), terminals), terminalParked)
            : null,
        // Card shell pane — a claude the operator runs in a card's shell is never that card.
        byCompanion: () =>
          namedByShellPane(
            newSessionId,
            getShellCompanions()?.terminalIds() ?? [],
            terminals,
            processSessions
          )
      },
      (message) => console.warn(message)
    )
    if (target === null) return false
    return adoptCard(target.terminalId, target.sessionId, newSessionId, target.proof)
  }

  /** Re-key a live launched terminal's card from `oldSessionId` to `newSessionId`. Shared by
   *  both proofs; `proof` only labels the log line. Reached ONLY through `findAdoptionTarget`,
   *  which has already refused a non-UUID id (SEC-1). */
  function adoptCard(
    terminalId: string,
    oldSessionId: string,
    newSessionId: string,
    proof: 'pid' | 'cwd'
  ): boolean {
    const launchService = getLaunchService()
    if (launchService === null) return false
    const stored = reducer.snapshotMap().get(oldSessionId)
    if (stored === undefined) {
      // The card left by another path (stop/exit) — any orphan record is stale, drop it.
      orphanRegistry.clear(terminalId)
      return false
    }
    // Main-owned data reshaped by main (parse-once boundary: never re-run through SessionSchema).
    // Workspaces — `{ ...stored, id: newSessionId }` already carries `workspaceId` (it is on
    // `stored`, a full `Session`), so the rebound card keeps its workspace with no extra code.
    launchedSet.add(newSessionId)
    // The card keeps its open permission prompt across the rebind: no second
    // `permission_requested` for the same wait.
    permissionMetric.rebind(oldSessionId, newSessionId)
    // Rebind BEFORE the upsert: the upsert's delta writes the new id's live record, which asks
    // the launch service whether that id can send (`canSendFor`, by the moved `lastSessionId`).
    launchService.rebind(terminalId, newSessionId)
    reducer.upsertLaunched({ ...stored, id: newSessionId }).forEach(handleDelta)
    // D-10 — a rename waiting for the next prompt follows the card to its new id, or the next
    // prompt's read-back reverts it to claude's stale title (pendingTitles.ts `rebind`).
    // Context's setup follows the card too; the mod's next report arrives under the new id. So do
    // its goal task links, its MCP tokens (the same claude keeps its loaded configs), a
    // planner's proposal, its memory activity and the origin of the memory items it saved.
    moveCardState(cardStateDeps(), oldSessionId, newSessionId)
    sendLaunchCorrelated(windowSink, terminalId, newSessionId)
    // R8 — tell an API stream on the OLD id where the card went, BEFORE its removal: the stream
    // ends on `session.rebound {newId}` and never reports the rebind as `session.removed`. The new
    // id is already on the board (upserted above), so a client that re-subscribes finds it. The old
    // id was a launched card, so this passes the same board-ship membership the deltas do.
    apiHub.emit({ type: 'session.rebound', id: oldSessionId, newId: newSessionId })
    reducer.applyHookStatus(oldSessionId, { kind: 'removed' }).forEach(handleDelta)
    orphanRegistry.clear(terminalId)
    // PATH + CODE only — never the cwd (leaks the filesystem layout) or any hook field.
    console.warn(`[c9watch][hooks] path=(hook) code=hook_session_id_rebound proof=${proof}`)
    return true
  }

  // The transcript tail — the ONE fact no Claude Code hook reports: an Esc interrupt.
  //
  // Probe-verified twice (claude 2.1.250, both `command` and `http` hooks): pressing Esc
  // fires no hook of any kind, and no idle notification follows even after 90 seconds.
  // Claude does record it in its own session transcript the instant it happens, so the
  // app tails that file.
  //
  // (Background work needs nothing here — the `Stop` payload reports it directly in
  // `background_tasks`; see hooks/backgroundTasks.ts.)
  /**
   * The ONE way an interrupt demotes a card. Both interrupt detectors land here — the Esc
   * KEYSTROKE seen on the pty, and the `[Request interrupted by user]` marker the transcript
   * tail finds — so the rule below cannot drift between them.
   *
   * The rule: an interrupt demotes to idle, unless the last `Stop` said background work was
   * still running; then the reducer shows `Working` (`interrupt`). Running work is never idle,
   * and a task that never ends (a dev server) keeping the card on Working is that task's fault,
   * not the status's (owner, 2026-10-26; this reverses R5). If claude later wakes on the task's
   * completion, that turn's own hooks move the card again.
   */
  function demoteOnInterrupt(sessionId: string, code: string): void {
    // Claude is now sitting at its prompt waiting, and the operator is the one who
    // pressed the key — so this is idle-by-truth (Working while work runs), no notification.
    console.log(`[c9watch][hooks] code=${code} session=${sessionId}`)
    reducer
      .applyHookStatus(sessionId, { kind: 'status', status: 'WaitingForInput', interrupt: true })
      .forEach(handleDelta)
  }

  // Agent view (spec 2026-10-06-agent-view-parked-session) — has this terminal's claude moved
  // its conversation into a background job (←)? Read from claude's own records; false on any
  // failure (fail closed = today's behaviour).
  function terminalParked(terminalId: string): boolean {
    const pid = getTerminalManager()?.pidOf(terminalId) ?? null
    return pid !== null && processSessions.parkedUnder(pid)
  }
  /** Parked, and `sessionId` is not the parked job's readable current id (positive evidence
   *  only — the job's own events, and every event when no job id is readable, are kept). */
  function parkedAway(terminalId: string, sessionId: string): boolean {
    const pid = getTerminalManager()?.pidOf(terminalId) ?? null
    return pid !== null && parkedAwayFromJob(sessionId, pid, processSessions)
  }

  const hookServer = createHookServer({
    // T-D13 — a hook, mod report or prompt origin speaks for its own session only (a card on the
    // board is live, as `isSessionLive` decides).
    channel: { resolve: (token) => hookChannel.resolve(token), isLive: isSessionLive },
    onHookEvent: (evt) => {
      // Name-sync READ-BACK — claude's own name for the session, reported on every
      // `UserPromptSubmit`. This runs BEFORE the status mapping (and before its unknown-event
      // early return) because a name correction must not depend on the event also producing a
      // status change. CLAUDE is the authority on its own name: it may differ from what we
      // asked for because a live-name collision made claude add a suffix, because the operator
      // typed `/rename` in the terminal, or because accepting a plan retitled the session.
      // Only rename on a REAL difference — `renameSession` emits a `session.updated`
      // unconditionally, so comparing first is what keeps every prompt from shipping a
      // redundant delta. Never log `session_title` (operator content).
      // `pendingTitles.has` is NON-consuming: the server consumes the title AFTER this
      // callback returns, when it builds the response. A pending push means the incoming
      // `session_title` predates that push and must not be believed.
      const readBack = titleReadBackRename(
        evt,
        reducer.snapshotMap().get(evt.session_id)?.sessionName,
        pendingTitles.has(evt.session_id)
      )
      if (readBack !== null) {
        reducer.renameSession(evt.session_id, readBack).forEach(handleDelta)
      }

      // Agent view — the agent LIST reports OTHER agents under this card's old id. One card =
      // one session: drop it before it can move the card (sessionRebind.ts).
      const listLaunch = getLaunchService()
      const listTerminals = getTerminalManager()
      if (
        listLaunch !== null &&
        listTerminals !== null &&
        isAgentListNotification(evt, { launch: listLaunch, live: listTerminals, parkedAway })
      ) {
        console.warn('[c9watch][hooks] path=(hook) code=hook_agent_view_notification_ignored')
        return
      }

      const change = hookStatus(evt)

      // Session-rebind PART 2 — an UNKNOWN id posting a status may be that same pty under its
      // new id. Adopt only under sessionRebind.ts's narrow proof; anything looser would put an
      // external session on the board (Story 3.3 ship gate). A miss falls through to the
      // unchanged `hook_unknown_id` no-op below. Runs BEFORE the tracking gate, so a session
      // under its new `/clear` id is known by then and keeps its transcript tail.
      if (change?.kind === 'status' && !reducer.snapshotMap().has(evt.session_id)) {
        adoptOrphanedCard(evt.cwd ?? '', evt.session_id, cwdFallbackMayAdopt(evt))
      }

      // Tail the transcript and record the background verdict — for a KNOWN id only (SEC-2:
      // an unknown POST must not grow a watcher; SEC-3: its raw id is never logged). Runs
      // before the unknown-event return, so an event we do not map still records its verdict.
      trackHookEvent(evt, reducer.snapshotMap().has(evt.session_id), tracking)
      // UX-08 — the record learns where claude keeps this conversation, so Open can tell when
      // claude has since deleted it. Known, launched ids only (the same gate as the tail).
      const knownSession = reducer.snapshotMap().get(evt.session_id)
      const knownLaunched = knownSession !== undefined && launchedSet.has(evt.session_id)
      if (knownLaunched && evt.transcript_path !== undefined) {
        livePastSessions.notePath(knownSession, evt.transcript_path)
      }

      if (change === null) return // unrecognized event — ignore

      // Session-rebind PART 1 — removal is STOP/EXIT-driven (CLAUDE.md); this hook is only
      // belt-and-suspenders. A SessionEnd for a session whose pty is STILL ALIVE is therefore
      // not a removal at all — it is claude changing its own session id mid-run. Keep the card
      // and remember the terminal so the new id can adopt it below.
      const launchService = getLaunchService()
      const terminalManager = getTerminalManager()
      // The rest, in its one order, is `routeHookEnd` (memorySavePoints.ts, tested): keep,
      // archive, or apply, and memory's save points beside them. A kept `/clear` ends the OLD
      // id there, while the card still holds it; the rebind (`adoptCard` → `moveCardState`)
      // comes with a later hook of the new id (R34). A `Stop` or `StopFailure` is applied
      // first, then counted as a finished turn.
      routeHookEnd({
        sessionId: evt.session_id,
        evt,
        removed: change.kind === 'removed',
        knownLaunched,
        // ST-7 — on a /clear the kept card also goes idle under its old id (no SessionStart
        // reaches an http hook); the new id's first hook adopts it as usual.
        keep:
          launchService === null || terminalManager === null
            ? null
            : () =>
                keepCardOnLiveSessionEnd(evt, {
                  launch: launchService,
                  live: terminalManager,
                  orphans: orphanRegistry,
                  parked: terminalParked,
                  now: Date.now(),
                  applyStatus: (sessionId, status) =>
                    reducer.applyHookStatus(sessionId, status).forEach(handleDelta),
                  log: (message) => console.warn(message)
                }),
        // Past sessions (D-3) — a SessionEnd that is not kept (the pty-alive guard did NOT keep
        // the card) is a real removal: archive it, belt-and-suspenders behind Stop/exit. Rides
        // the SAME removeLaunchedSession chokepoint as terminal:stop/onExit/the explicit exits.
        archive: () => removeLaunchedSession(evt.session_id, 'archive'), // idempotent
        apply: () => reducer.applyHookStatus(evt.session_id, change).forEach(handleDelta),
        extractor,
        log: (line) => console.warn(line)
      })
    },
    // Name-sync WRITE — read-and-clear, so the name is pushed to claude exactly ONCE. Pushing
    // it every prompt would fight claude's collision rule and re-suffix the name forever
    // (see pendingTitles.ts).
    takePendingTitle: (sessionId) => {
      const name = pendingTitles.take(sessionId)
      // D-11 — the push is on its way in this response; the ⟳ mark comes off the card now.
      if (name !== null) reducer.clearNameSyncPending(sessionId).forEach(handleDelta)
      return name
    },
    // The bridge mod's report (spec 2026-10-18 §2); an unknown id is dropped there.
    onModReport: (report) => sessionSetup.accept(report),
    // Who sent a prompt (spec 2026-10-23): an operator origin clears a sticky ask. Live means a
    // card on the board, as `sessionSetup.accept` decides it (`isSessionLive`); any
    // other id is dropped and answered 409.
    onModPrompt: (prompt) =>
      applyModPrompt(
        {
          isLive: isSessionLive,
          promptOrigin: reducer.promptOrigin,
          onDelta: handleDelta,
          log: (line) => console.warn(line)
        },
        prompt
      ),
    // The app's MCP endpoints (mcp/mcpEndpoint.ts `appMcpRoutes`), each behind its own
    // per-launch bearer tokens.
    mcpRoutes: appMcpRoutes(
      {
        goals: goalMcp.endpoint,
        memory: memoryMcp.endpoint,
        ...(filesMcp === undefined ? {} : { files: filesMcp.endpoint }),
        ...(sessionsMcp === undefined ? {} : { sessions: sessionsMcp.endpoint })
      },
      (line) => console.warn(line)
    ),
    // The `watcher-memory` mod's routes (`/mod/memory/*`), behind the memory server's tokens
    // (memory/modMemoryWiring.ts).
    tokenRoutes: memoryMcp.modRoutes,
    log: (err) => console.warn(`[c9watch][hooks] dropped hook path=${err.path} code=${err.code}`),
    // SEC-6 / UX-05 — only a bind THIS process made lets a spawn carry `--settings`.
    onListening: (port) => {
      serverHealth.hookBound()
      onHookListening?.(port)
    },
    onError: (errno) => serverHealth.hookFailed(errno),
    ...(hookPort === undefined ? {} : { port: hookPort })
  })

  // Story 6.4 — ENGINE START (the c9watch feed is retired; nothing is spawned here).
  //
  // (1) The Story-5.3 COLD-LOAD-COMPLETE contract: the renderer skeleton clears on the
  //     one-time `CH.watchStatus { reconnecting: false }` push. Emit that same signal when a
  //     window is attached (`windowAttached`, the window's `ready-to-show`), validated AT SOURCE
  //     (zod-boundaries.md: main→renderer = validate at source; CH.* const, never a literal).
  //     `reconnecting: true` is never sent anymore (there is no watch child to lose) — the
  //     channel + payload types stay; the renderer consumes the push purely as the cold-load
  //     signal.
  //
  //     TIMING: the retired feed emitted this after `await c9watch list` — a real async
  //     gap that let the renderer's onStatus subscription (a React effect, mounted just
  //     after first paint / 'ready-to-show') attach first. Preserve an equivalent gap:
  //     defer the emit a tick, then re-emit once after a short beat as belt-and-
  //     suspenders — the consumer is idempotent (`setReconnecting(false)` on an
  //     already-cold-loaded store is a no-op), so the repeat can never flap the UI,
  //     while a lost first emit can strand the skeleton forever.
  const emitEngineStarted = (): void => {
    if (windowSink.isDestroyed()) return
    const r = WatchStatusSchema.safeParse({ reconnecting: false })
    if (!r.success) {
      const issue = r.error.issues[0]
      console.error(
        `[c9watch][engine] dropped watch:status path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
      )
      return
    }
    windowSink.send(CH.watchStatus, r.data)
  }

  // (2) Story 2.3 — seed the initial tray badge. At cold start the launched-set is
  //     empty (nothing launched yet), so this is 0 — the empty board is the NORMAL
  //     cold state (FR-1 amended / F5). Same membership source as the board (Story 3.3).
  tray.setCount(computeBadgeCount(reducer.snapshotMap(), (id) => launchedSet.has(id)))

  /** Stop everything the engine started. Idempotent; nothing here throws. Called on quit (the
   *  window's `closed`, hub.dispose). */
  function dispose(): void {
    if (disposed) return
    disposed = true
    // Story 2.3 — destroy the tray controller (no leaked Tray).
    tray.destroy()
    // Attention reminders and rules — clear every armed timer so none fires after the quit.
    reminders.dispose()
    rulesEngine.dispose()
    // Programmatic API — drop every subscriber, so none is notified for a board that is gone. The
    // open SSE streams themselves end when the server closes or when their client goes.
    apiHub.clear()
    // Hook-status feature — close the hook listener, so a dev HMR reload does not leak it and hit
    // EADDRINUSE on the next bind. close() never throws.
    hookServer.close()
    serverHealth.hookClosed()
    // Stop every transcript tail so no fs watch outlives the engine.
    transcriptWatcher.dispose()
  }

  return {
    board,
    api,
    reducer,
    tracker,
    rulesEngine,
    onBoardEvent: (cb) => {
      boardListeners.add(cb)
      return () => void boardListeners.delete(cb)
    },
    onRaised: (cb) => {
      raisedListeners.add(cb)
      return () => void raisedListeners.delete(cb)
    },
    onReminded: (cb) => {
      remindedListeners.add(cb)
      return () => void remindedListeners.delete(cb)
    },
    onTranscriptGrow: (cb) => {
      growListeners.add(cb)
      return () => void growListeners.delete(cb)
    },
    transcriptGrown: (sessionId) => grown.has(sessionId),
    windowAttached: () => {
      setTimeout(emitEngineStarted, 0)
      setTimeout(emitEngineStarted, ENGINE_STARTED_RESEND_MS)
    },
    dispose
  }
}
/** Story 6.4 — the one guarded re-emit of the cold-load-complete signal (see above). */
const ENGINE_STARTED_RESEND_MS = 1_000
