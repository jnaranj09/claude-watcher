// The SessionHub (spec 2026-11-25 §1): session truth that outlives the window.
//
// Built ONCE at app-ready, before any window, and kept until quit: the native session engine
// (hub/sessionEngine.ts `createSessionEngine`: reducer, rules, tracker, notifier, reminders, tray,
// hook server, transcript tails, API event hub) plus who is looking at what (the viewers). It
// starts with no window; `attachWindow` hands it the window's `WindowPort` (hub/windowView.ts) on
// `ready-to-show`, `detachWindow` drops it on `closed`, and `dispose` (right after, on quit)
// closes the hook listener. With no window the engine still reduces every hook event; only the
// pushes to the renderer are dropped.
//
// Smoke mode builds no hub (index.ts): its hook listener would bind the port the packaged app holds.
// Every caller that once looked a per-window map up by `event.sender` asks the hub instead.
import { CH, type Channel, type WatchSnapshotPayload } from '../../shared/ipc/contract'
import { LaunchRequestedSchema, LaunchTerminalGoneSchema } from '../../shared/schemas/launch'
import type { Session } from '../../shared/schemas/session'
import type { RemoteSession } from '../../shared/remote/protocol'
import type { ApiSeam } from '../api/apiSeam'
import type { AttentionTracker } from '../c9watch/attention'
import type { Reducer } from '../c9watch/reducer'
import { sendLaunchCorrelated } from '../ipc/sendLaunchCorrelated'
import { isViewedAnywhere, isViewingSession } from '../kde/viewedSession'
import type { LaunchRequest, MintedLaunchSpawn } from '../pty/launchSession'
import { SHELL_COMPANION_SUFFIX } from '../pty/shellCompanion'
import { buildLaunchedSession } from '../pty/launchSynthesis'
import { launchTags } from '../rules/launchTags'
import type { RulesEngine } from '../rules/rulesEngine'
import { buildWatchSnapshot, type SnapshotTerminal } from './watchSnapshot'
import {
  createSessionEngine,
  type LaunchBoardSeam,
  type SessionEngine,
  type SessionEngineDeps
} from './sessionEngine'
import type { WindowPort } from './windowView'

/** Who looks at the sessions (spec §1 "Viewers"). The hub holds the window viewer while a window
 *  is attached; a remote viewer (the paired phone) is the remote server's to add
 *  (`setRemoteViewer`), with the cols×rows of its `view`: they are the pty size it owns (spec §4). */
export type Viewer =
  | { kind: 'window'; focused: boolean; terminalId: string | null }
  | { kind: 'remote'; deviceId: string; terminalId: string | null; cols: number; rows: number }

/** The engine's dependencies, without the three the hub supplies itself. */
export type SessionHubDeps = Omit<
  SessionEngineDeps,
  'window' | 'isViewing' | 'isViewedAnywhere' | 'requestLaunch'
>

/** The pty size a spawn gets before any `CH.terminalResize` has reported one (spec §2). */
export const DEFAULT_PTY_SIZE = { cols: 120, rows: 40 } as const

export interface SessionHub extends LaunchBoardSeam {
  /** The window's `ready-to-show`: its pushes start, and it gets the cold-load signal. After
   *  `dispose` it is a no-op that logs `code=attach_after_dispose`. */
  attachWindow(port: WindowPort): void
  /** The window's `closed`: no more pushes, no window viewer. */
  detachWindow(): void
  /** The board and the live session terminals as the window's page loads (`CH.watchSnapshot`,
   *  spec §1 "Renderer reload or crash recovery"), validated at source; null when the payload
   *  failed its schema (logged). The window's view calls it on every load. */
  watchSnapshot(): WatchSnapshotPayload | null
  /** A session terminal's pty ended (its own exit): forget its label and workspace. A stop with no
   *  exit event (Archive, Delete) is forgotten at the next `watchSnapshot`. */
  terminalEnded(terminalId: string): void
  /** The attached window, or null (the Quit guard raises it and pushes its modal through it). */
  window(): WindowPort | null
  /** UX-13 — the terminal the window's focused view shows (`CH.viewFocusedTerminal`), null on the
   *  board. Ignored while no window is attached. */
  setFocusedTerminal(terminalId: string | null): void
  viewers(): readonly Viewer[]
  /** The phone's view changed (its `view` frame, or its socket closing: null). The pty size owner
   *  is derived from it (spec §4), so every terminal's owner is re-derived at once. */
  setRemoteViewer(viewer: Extract<Viewer, { kind: 'remote' }> | null): void
  /** The desktop rule (UX-13): the window has the OS focus and its focused view shows this
   *  session's terminal. Gates desktop popups and sound. */
  isViewingSession(sessionId: string): boolean
  /** The desktop rule, or the remote viewer shows this session's terminal (spec §1). */
  isViewedAnywhere(sessionId: string): boolean
  /** The board feeds the remote server subscribes to (spec §7): see `SessionEngine`. */
  onBoardEvent: SessionEngine['onBoardEvent']
  onRaised: SessionEngine['onRaised']
  onReminded: SessionEngine['onReminded']
  /** The phone Chat view's grow feed and its yes/no (spec 2026-12-16): see `SessionEngine`. */
  onTranscriptGrow: SessionEngine['onTranscriptGrow']
  transcriptGrown: SessionEngine['transcriptGrown']
  /** The launched cards as the phone sees them: the enriched board card plus its `terminalId`
   *  (`terminalIdFor`). A card with no terminal (a binding already gone) is left out: the phone
   *  could not act on it. */
  remoteSessions(): RemoteSession[]
  /** The terminal bound to a session (the reverse of `sessionIdForTerminal`), or null. */
  terminalIdFor(sessionId: string): string | null
  /** The dead pane's `New session` (case (b)) for a caller with no window: mint afresh and spawn
   *  the terminal's recipe in place. `not_dead` while its pty lives, `unknown_terminal` when no
   *  launch recipe exists for it, `spawn_failed` when the pty did not start. */
  respawnDead(terminalId: string): 'ok' | 'unknown_terminal' | 'not_dead' | 'spawn_failed'
  /** A session terminal was stopped by a caller that is not the window (a phone Archive or
   *  Delete): forget it for reloads and tell the window to drop its entry (`CH.launchTerminalGone`). */
  terminalGone(terminalId: string): void
  getSession(sessionId: string): Session | undefined
  list(): Session[]
  readonly reducer: Reducer
  /** The telemetry acknowledge reads the session's column and when it entered it. */
  readonly tracker: Pick<AttentionTracker, 'columnOf' | 'enteredColumnAt'>
  /** A rule saved or removed re-arms or cancels the engine's timers. */
  readonly rules: Pick<RulesEngine, 'onRuleSaved' | 'onRulesRemoved'>
  /** The API's seam, or null while no window is attached: the board reads (`sessions.list`, `.get`,
   *  `.events`) answer 503 `no_window` then, as they did before the hub. A launch does not need
   *  the window: see `launchSeam`. */
  apiSeam(): ApiSeam | null
  /** The launch half of the API seam, always available: main spawns the pty itself, so an API
   *  create and a goals launch need no window (spec §2). */
  launchSeam(): Pick<ApiSeam, 'requestLaunch' | 'awaitSessionId'>
  /** THE one way a session spawns (spec §2): register the recipe (`launchService.launch`), mint,
   *  spawn the pty at the desktop's last size, synthesize the card, then push the exact
   *  terminal-to-session binding (`CH.launchCorrelated`) and ask the window to register the
   *  terminal hidden (`CH.launchRequested`). Used by the in-app launches, the API create, the goals
   *  launches and the Past sessions Open, Import and Resume. A refused folder throws
   *  `folder_missing`. The terminal is typeable at once; the window's mount only attaches a reader.
   *  `workspaceId` is the one the card was stamped with. */
  launchAndSpawn(req: LaunchRequest): { terminalId: string; workspaceId: string }
  /** The spawn half, for a terminal whose recipe is already registered and just minted: spawn at
   *  the desktop's last size, synthesize the card, push the binding. `CH.terminalOpen` calls it for a
   *  dead session terminal (case b); `launchAndSpawn` calls it after `launch()`. False when the pty
   *  did not spawn (the manager already pushed the dead-terminal signal) or the manager is absent. */
  spawnMinted(terminalId: string, minted: MintedLaunchSpawn): boolean
  /** True ONCE for a terminal `launchAndSpawn` spawned that no window has opened yet. A dead one
   *  then answers its first open with a dead pane, never a respawn (which would start a new
   *  claude without anyone seeing why the first one died); only a terminal that had a reader may
   *  respawn (case b). */
  consumeFirstOpen(terminalId: string): boolean
  /** The most recent size any `CH.terminalResize` reported, for any terminal. */
  noteDesktopSize(cols: number, rows: number): void
  /** The session a launched terminal is bound to, or null (a plain shell, a never-minted launch). */
  sessionIdForTerminal(terminalId: string): string | null
  /** Quit: forget what the hub holds per terminal (the desktop size, and every shell companion
   *  entry: `terminalManager.destroyAll` already killed their ptys). The quit path's
   *  `clearTerminalOwners` dependency. */
  clearTerminals(): void
  /** Quit: stop the engine (timers, tray, hook listener, transcript tails); every board write is a
   *  no-op after it. Idempotent. */
  dispose(): void
}

export function createSessionHub(deps: SessionHubDeps): SessionHub {
  let port: WindowPort | null = null
  let focusedTerminalId: string | null = null
  let disposed = false

  const sessionIdFor = (terminalId: string): string | null =>
    deps.getLaunchService()?.sessionIdFor(terminalId) ?? null

  /** The phone's viewer, or null while none is connected. */
  let remoteViewer: Extract<Viewer, { kind: 'remote' }> | null = null

  function viewers(): Viewer[] {
    const list: Viewer[] = []
    if (port !== null) {
      const focused = !port.isDestroyed() && port.isFocused()
      list.push({ kind: 'window', focused, terminalId: focusedTerminalId })
    }
    if (remoteViewer !== null) list.push(remoteViewer)
    return list
  }

  /** The desktop rule's inputs, read from the window viewer. */
  const desktop = {
    windowFocused: () => viewers().some((v) => v.kind === 'window' && v.focused),
    focusedTerminalId: () => (port === null ? null : focusedTerminalId),
    sessionIdFor
  }

  const viewing = (sessionId: string): boolean => isViewingSession(sessionId, desktop)

  /** The attached window as a push target: a send with no window, or a destroyed one, is dropped. */
  const windowSink = {
    send: (channel: Channel, payload: unknown): void => {
      if (port !== null && !port.isDestroyed()) port.send(channel, payload)
    },
    isDestroyed: (): boolean => port === null || port.isDestroyed()
  }

  /** Terminals `launchAndSpawn` spawned that no window has opened yet. */
  const awaitingFirstOpen = new Set<string>()

  /** The label and workspace of every terminal `launchAndSpawn` spawned: a reloaded window
   *  registers the live ones again from it (`watchSnapshot`). Cleared on quit. */
  const launchedTerminals = new Map<string, SnapshotTerminal>()

  /** The most recent `CH.terminalResize`, for any terminal; null until the first one. */
  let lastDesktopSize: { cols: number; rows: number } | null = null

  // `board` is read at call time: the engine is built below and takes `launchAndSpawn` as its
  // API seam's launch, and no launch runs before the hub is returned.
  function spawnMinted(terminalId: string, minted: MintedLaunchSpawn): boolean {
    const manager = deps.getTerminalManager()
    if (manager === null) return false
    const { cols, rows } = lastDesktopSize ?? DEFAULT_PTY_SIZE
    if (!manager.spawn(terminalId, minted.spawn, cols, rows)) return false
    // pidOf is null only if the pty died before this line (its exit already removed the terminal):
    // no card for a spawn that never lived. The launched-set and binding dust from the mint is
    // harmless: no delta ever carries that id, and a removal of a never-present id emits nothing.
    const ptyPid = manager.pidOf(terminalId)
    if (ptyPid === null) return false
    // The Session is CONSTRUCTED from main-owned values (the minted uuid, the picked cwd, the pty
    // pid), so it is NOT re-run through SessionSchema (parse-once boundary). `Connecting`
    // classifies into the `working` column; hooks own every later transition. The synthesis lives
    // in `buildLaunchedSession` (launchSynthesis.ts): keep this a one-line call.
    // Workspaces — stamp main's OWN active-workspace pointer at synthesis time; a launch that
    // names its workspace (a template's own scope, a past session's) lands there.
    const workspaceId = minted.workspaceId ?? deps.requireWorkspacesStore().activeId()
    // Remembered for the window's reload recovery (`watchSnapshot`). A respawn (case b) lands here
    // too, so its entry comes back with the pty.
    launchedTerminals.set(terminalId, { label: minted.displayName, workspaceId })
    engine.board.upsertLaunched(
      buildLaunchedSession(
        minted,
        ptyPid,
        workspaceId,
        // Rules (spec §2.1, T-21) — the launch rules run HERE, at spawn, so the card is born
        // tagged: one delta, no flash. Never on "first seen": /clear re-upserts under a new id and
        // must not run them again. A resume is born with the record's surviving tags; the launch
        // rules run for NEW launches only.
        minted.resume !== null
          ? minted.resume.tagIds
          : launchTags(deps.rulesSnapshot(), minted, workspaceId)
      )
    )
    // The exact terminalId ↔ sessionId binding, so the Starting-banner join is instant (no
    // ancestry walk). `mintSpawn` marked the launch already-joined, so the walk never fires a
    // second push for this pair.
    sendLaunchCorrelated(windowSink, terminalId, minted.sessionId)
    return true
  }

  function launchAndSpawn(req: LaunchRequest): { terminalId: string; workspaceId: string } {
    const launchService = deps.getLaunchService()
    if (launchService === null) throw new Error('launch service not initialized')
    const { terminalId } = launchService.launch(req)
    // No manager (a race against app-ready) spawns nothing now: the recipe is registered, so the
    // window's `terminal:open` finds a dead session terminal with a recipe and spawns it (case b).
    if (deps.getTerminalManager() !== null) {
      const minted = launchService.mintSpawn(terminalId)
      if (minted !== null) {
        spawnMinted(terminalId, minted)
        awaitingFirstOpen.add(terminalId)
      }
    }
    // The template's own scope when it has one, else main's active workspace: the value the card
    // was stamped with.
    const workspaceId = req.workspaceId ?? deps.requireWorkspacesStore().activeId()
    // Validate AT SOURCE before the push (main→renderer delta; zod-boundaries.md). `label` is
    // caller-supplied content, so a miss logs PATH + CODE only — never the value. The pty and the
    // card exist at this point: dropping the push loses the window's registration of the
    // terminal, not the session.
    const r = LaunchRequestedSchema.safeParse({ terminalId, label: req.name, workspaceId })
    if (!r.success) {
      const issue = r.error.issues[0]
      console.error(
        `[claude-watcher][hub] dropped launch:requested path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
      )
    } else {
      windowSink.send(CH.launchRequested, r.data)
    }
    return { terminalId, workspaceId }
  }

  const viewedAnywhere = (sessionId: string): boolean =>
    isViewedAnywhere(sessionId, {
      ...desktop,
      remoteTerminalId: () => {
        for (const v of viewers()) if (v.kind === 'remote') return v.terminalId
        return null
      }
    })

  const terminalIdFor = (sessionId: string): string | null =>
    deps.getLaunchService()?.terminalIdFor(sessionId) ?? null

  function respawnDead(terminalId: string): ReturnType<SessionHub['respawnDead']> {
    const manager = deps.getTerminalManager()
    const launchService = deps.getLaunchService()
    if (manager === null || launchService === null) return 'unknown_terminal'
    if (manager.has(terminalId)) return 'not_dead'
    if (launchService.peekSpawnOverride(terminalId) === null) return 'unknown_terminal'
    const minted = launchService.mintSpawn(terminalId)
    if (minted === null) return 'unknown_terminal'
    awaitingFirstOpen.delete(terminalId)
    return spawnMinted(terminalId, minted) ? 'ok' : 'spawn_failed'
  }

  const engine = createSessionEngine({
    ...deps,
    window: () => port,
    isViewing: viewing,
    isViewedAnywhere: viewedAnywhere,
    requestLaunch: launchAndSpawn
  })
  const { board, reducer } = engine

  const self: SessionHub = {
    ...board,
    attachWindow: (next) => {
      // A window after quit (macOS `activate` re-creating one) gets nothing: the engine is gone.
      if (disposed) {
        console.warn('[claude-watcher][hub] code=attach_after_dispose')
        return
      }
      port = next
      engine.windowAttached()
    },
    detachWindow: () => {
      port = null
      focusedTerminalId = null
    },
    terminalEnded: (terminalId) => {
      launchedTerminals.delete(terminalId)
    },
    terminalGone: (terminalId) => {
      launchedTerminals.delete(terminalId)
      const r = LaunchTerminalGoneSchema.safeParse({ terminalId })
      if (!r.success) {
        // A fixed code only: the id is caller content, and the zod issue stays out of the line.
        console.error('[claude-watcher][hub] code=terminal_gone_invalid')
        return
      }
      windowSink.send(CH.launchTerminalGone, r.data)
    },
    watchSnapshot: () => {
      const manager = deps.getTerminalManager()
      for (const terminalId of [...launchedTerminals.keys()]) {
        if (manager?.has(terminalId) !== true) launchedTerminals.delete(terminalId)
      }
      return buildWatchSnapshot({
        sessions: reducer.snapshotMap().values(),
        tracker: engine.tracker,
        isLaunched: (id) => deps.launchedSet.has(id),
        terminals: launchedTerminals,
        isLive: (terminalId) => manager?.has(terminalId) === true,
        sessionIdFor
      })
    },
    window: () => port,
    setFocusedTerminal: (terminalId) => {
      // A late push after the window went must not leave a stale entry behind.
      if (port !== null) focusedTerminalId = terminalId
    },
    viewers,
    setRemoteViewer: (viewer) => {
      remoteViewer = viewer
      deps.getTerminalManager()?.refreshSizeOwners()
    },
    isViewingSession: viewing,
    isViewedAnywhere: viewedAnywhere,
    onBoardEvent: engine.onBoardEvent,
    onRaised: engine.onRaised,
    onReminded: engine.onReminded,
    onTranscriptGrow: engine.onTranscriptGrow,
    transcriptGrown: engine.transcriptGrown,
    remoteSessions: () => {
      const sessions: RemoteSession[] = []
      for (const card of self.watchSnapshot()?.sessions ?? []) {
        const terminalId = terminalIdFor(card.id)
        if (terminalId !== null) sessions.push({ ...card, terminalId })
      }
      return sessions
    },
    terminalIdFor,
    respawnDead,
    getSession: (sessionId) => reducer.snapshotMap().get(sessionId),
    list: () => [...reducer.snapshotMap().values()],
    reducer,
    tracker: engine.tracker,
    rules: engine.rulesEngine,
    apiSeam: () => (port === null ? null : engine.api),
    launchSeam: () => ({
      requestLaunch: launchAndSpawn,
      awaitSessionId: engine.api.awaitSessionId
    }),
    launchAndSpawn,
    spawnMinted,
    consumeFirstOpen: (terminalId) => awaitingFirstOpen.delete(terminalId),
    noteDesktopSize: (cols, rows) => {
      lastDesktopSize = { cols, rows }
    },
    sessionIdForTerminal: sessionIdFor,
    clearTerminals: () => {
      lastDesktopSize = null
      awaitingFirstOpen.clear()
      launchedTerminals.clear()
      const companions = deps.getShellCompanions()
      for (const id of companions?.terminalIds() ?? []) {
        companions?.stopFor(id.slice(0, -SHELL_COMPANION_SUFFIX.length))
      }
    },
    dispose: () => {
      disposed = true
      remoteViewer = null
      port = null
      focusedTerminalId = null
      engine.dispose()
    }
  }
  return self
}

/** The hub as the one-entry board map `boardWorkspaceOf` reads (ipc/boardWorkspaceOf.ts keeps the
 *  signature it had when there was one board per window). Empty with no hub (smoke mode). */
export function hubBoard(hub: SessionHub | null): ReadonlyMap<'hub', SessionHub> {
  const boards = new Map<'hub', SessionHub>()
  if (hub !== null) boards.set('hub', hub)
  return boards
}

/** The hub's reducer as the list `computeLiveLaunchedSessions` reads (quit guard). */
export function hubReducers(hub: SessionHub | null): Reducer[] {
  return hub === null ? [] : [hub.reducer]
}
