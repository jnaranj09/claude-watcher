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
import type { Session } from '../../shared/schemas/session'
import type { ApiSeam } from '../api/apiSeam'
import type { AttentionTracker } from '../c9watch/attention'
import type { Reducer } from '../c9watch/reducer'
import { isViewedAnywhere, isViewingSession } from '../kde/viewedSession'
import type { RulesEngine } from '../rules/rulesEngine'
import { createSessionEngine, type LaunchBoardSeam, type SessionEngineDeps } from './sessionEngine'
import type { WindowPort } from './windowView'

/** Who looks at the sessions (spec §1 "Viewers"). The hub holds the window viewer while a window
 *  is attached; a remote viewer (the paired phone) is the remote server's to add. */
export type Viewer =
  | { kind: 'window'; focused: boolean; terminalId: string | null }
  | { kind: 'remote'; deviceId: string; terminalId: string | null }

/** The engine's dependencies, without the two the hub supplies itself. */
export type SessionHubDeps = Omit<SessionEngineDeps, 'window' | 'isViewing'>

export interface SessionHub extends LaunchBoardSeam {
  /** The window's `ready-to-show`: its pushes start, and it gets the cold-load signal. After
   *  `dispose` it is a no-op that logs `code=attach_after_dispose`. */
  attachWindow(port: WindowPort): void
  /** The window's `closed`: no more pushes, no window viewer. */
  detachWindow(): void
  /** The attached window, or null (the Quit guard raises it and pushes its modal through it). */
  window(): WindowPort | null
  /** UX-13 — the terminal the window's focused view shows (`CH.viewFocusedTerminal`), null on the
   *  board. Ignored while no window is attached. */
  setFocusedTerminal(terminalId: string | null): void
  viewers(): readonly Viewer[]
  /** The desktop rule (UX-13): the window has the OS focus and its focused view shows this
   *  session's terminal. Gates desktop popups and sound. */
  isViewingSession(sessionId: string): boolean
  /** The desktop rule, or the remote viewer shows this session's terminal (spec §1). */
  isViewedAnywhere(sessionId: string): boolean
  getSession(sessionId: string): Session | undefined
  list(): Session[]
  readonly reducer: Reducer
  /** The telemetry acknowledge reads the session's column and when it entered it. */
  readonly tracker: Pick<AttentionTracker, 'columnOf' | 'enteredColumnAt'>
  /** A rule saved or removed re-arms or cancels the engine's timers. */
  readonly rules: Pick<RulesEngine, 'onRuleSaved' | 'onRulesRemoved'>
  /** The API's seam, or null while no window is attached: a launch needs the renderer, so the API
   *  answers 503 `no_window` then, as it did before the hub. */
  apiSeam(): ApiSeam | null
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

  function viewers(): Viewer[] {
    if (port === null) return []
    const focused = !port.isDestroyed() && port.isFocused()
    return [{ kind: 'window', focused, terminalId: focusedTerminalId }]
  }

  /** The desktop rule's inputs, read from the window viewer. */
  const desktop = {
    windowFocused: () => viewers().some((v) => v.kind === 'window' && v.focused),
    focusedTerminalId: () => (port === null ? null : focusedTerminalId),
    sessionIdFor
  }

  const viewing = (sessionId: string): boolean => isViewingSession(sessionId, desktop)

  const engine = createSessionEngine({ ...deps, window: () => port, isViewing: viewing })
  const { board, reducer } = engine

  return {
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
    window: () => port,
    setFocusedTerminal: (terminalId) => {
      // A late push after the window went must not leave a stale entry behind.
      if (port !== null) focusedTerminalId = terminalId
    },
    viewers,
    isViewingSession: viewing,
    isViewedAnywhere: (sessionId) =>
      isViewedAnywhere(sessionId, {
        ...desktop,
        remoteTerminalId: () => {
          for (const v of viewers()) if (v.kind === 'remote') return v.terminalId
          return null
        }
      }),
    getSession: (sessionId) => reducer.snapshotMap().get(sessionId),
    list: () => [...reducer.snapshotMap().values()],
    reducer,
    tracker: engine.tracker,
    rules: engine.rulesEngine,
    apiSeam: () => (port === null ? null : engine.api),
    dispose: () => {
      disposed = true
      port = null
      focusedTerminalId = null
      engine.dispose()
    }
  }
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
