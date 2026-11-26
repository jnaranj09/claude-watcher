// Programmatic API — what the API needs from the session truth, plus the fan-out hub that feeds
// the open SSE streams.
//
// The API never reaches into the reducer or the tracker itself: main already owns that truth and
// already enriches + gates every delta before it ships to the renderer (`.claude/rules/state.md`).
// This interface is that same stage, exposed sideways. The SessionHub hands the board half out only
// while a window is attached (`hub.apiSeam()`), which is why it is nullable at the call site
// (`ApiContext.seam()`): with no window the reads answer `no_window` rather than inventing a board.
// The launch half needs no window (main spawns the pty itself) and comes from `hub.launchSeam()`
// (`ApiContext.launcher()`).
import type { SessionRemovedEvent, SessionUpdatedEvent } from '../../shared/ipc/contract'
import type { ApiSession } from '../../shared/schemas/api'
import type { LaunchRequest } from '../pty/launchSession'

/**
 * The two deltas an API client cares about. `attention.raised` is NOT here: it is an alert, and
 * the status change that raised it already rides the enriched `session.updated` the client sees.
 * The frozen `AttentionEvent` union is not reshaped — this names a SUBSET of it.
 */
export type ApiSessionEvent = SessionUpdatedEvent | SessionRemovedEvent | ApiSessionReboundEvent

/**
 * R8 — API-ONLY: the card left `id` for `newId` (claude's `/clear`). Emitted by main's adoptCard
 * BEFORE the old id's `session.removed`, so a stream on the old id ends on this frame and never
 * reports the rebind as a deletion. It is not an `AttentionEvent` (that union is frozen) and never
 * reaches the renderer.
 */
export interface ApiSessionReboundEvent {
  type: 'session.rebound'
  id: string
  newId: string
}

/** What the API needs from the session truth. Built once by the session engine
 *  (hub/sessionEngine.ts) beside the board seam; the SessionHub hands it out. */
export interface ApiSeam {
  listSessions(): ApiSession[]
  getSession(id: string): ApiSession | null
  /** Enriched `session.updated` / `session.removed` deltas (and the API-only `session.rebound`),
   *  AFTER the board-ship gate — so a
   *  session the board never shows (an external, non-app-launched one) never reaches a client
   *  either. Returns the unsubscribe. */
  onEvent(cb: (event: ApiSessionEvent) => void): () => void
  /** The hub's `launchAndSpawn`: register the recipe, spawn the pty in main and synthesize the card,
   *  then push `launch:requested` so the window registers the terminal hidden. The Goals sheet's
   *  `goals:start-sessions`, `goals:plan` and `goals:decide-proposal` launch through it too. */
  requestLaunch(req: LaunchRequest): { terminalId: string; workspaceId: string }
  awaitSessionId(terminalId: string, timeoutMs: number): Promise<string>
}

/** The seam's event side, as an object main can emit into. One for the app (the engine's). */
export interface ApiEventHub {
  emit(event: ApiSessionEvent): void
  onEvent(cb: (event: ApiSessionEvent) => void): () => void
  /** Drop every subscriber — the engine was disposed (quit). */
  clear(): void
}

/**
 * The fan-out. One delta, every open stream.
 *
 * Two things are load-bearing. The iteration copies the set, so a subscriber that unsubscribes
 * (or subscribes) while being notified cannot mutate the collection being walked. And a
 * subscriber that THROWS is caught: an SSE sink writing to a socket the client just dropped must
 * not take the other streams — or the emitting main-process path — down with it (never-crash
 * past the boundary). The catch logs a CODE only: an event carries a session name and a
 * `projectPath`, and an Error thrown from a sink can carry either.
 */
export function createApiEventHub(
  log: (message: string) => void = (m) => console.warn(m)
): ApiEventHub {
  const subscribers = new Set<(event: ApiSessionEvent) => void>()
  return {
    emit(event) {
      for (const cb of [...subscribers]) {
        try {
          cb(event)
        } catch {
          log('[claude-watcher][api] code=subscriber_threw')
        }
      }
    },
    onEvent(cb) {
      subscribers.add(cb)
      return () => {
        subscribers.delete(cb)
      }
    },
    clear() {
      subscribers.clear()
    }
  }
}
