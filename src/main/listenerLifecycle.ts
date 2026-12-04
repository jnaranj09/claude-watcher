// The listener lifecycle — start/stop/restart one listener from a config, shared by the local API
// (`api/apiLifecycle.ts`) and the remote server (`remote/remoteLifecycle.ts`).
//
// A pure state machine over an INJECTED `start`, so `index.ts` holds one line per event
// (`apply(next)` on every settings patch, `stop()` on quit) and the decision of whether that patch
// means anything lives here, unit-tested, with nothing from Electron in reach.
//
// Two properties this exists to hold:
//   - `apply` is IDEMPOTENT. Every settings patch calls it, including the ones that only changed
//     the font size, so it compares the requested config (`same`) and does nothing when nothing moved — a
//     needless restart drops every open SSE stream out from under its client.
//   - Nothing here throws. A `start` that throws (the listener could not be constructed) and a
//     `close` that throws are both contained and logged as a CODE, leaving the lifecycle STOPPED
//     so the next `apply` retries rather than short-circuiting on a stale entry. This is main's
//     settings handler and its quit path; a throw out of either is a broken app.
//
// R11 — a bind failure is ASYNC: `listen()` returns, and `EADDRINUSE` arrives later on the
// server's `error` event. Until that was wired here the lifecycle kept its entry, believed it was
// running, and short-circuited every later `apply` — the API stayed down until a restart. The
// `onError` callback now clears the entry (so the next apply retries) and reports the state.
//
// NEVER-LOG-THE-VALUE: a caught error is reported by code alone — a bind error's message carries
// the host and port, and it says nothing the code does not.
// The log tag (`api`, `remote`) is the adapter's: `[claude-watcher][<tag>] code=…`.
// [.claude/rules/zod-boundaries.md; src/main/api/apiServer.ts]

/** What the machine reports. An adapter may add states of its own around it (the remote server's
 *  `no_tailscale`, before anything is started). */
export type ListenerState = 'off' | 'starting' | 'listening' | 'port_in_use' | 'failed'

/** The handle `start` hands back. `ApiServer` (apiServer.ts) satisfies it structurally. */
export interface ListenerHandle {
  close(): void
}

/** The listener we own while running. `boundPort` fills in when the bind reports. */
interface RunningListener<C> {
  config: C
  handle: ListenerHandle | null
  boundPort: number | null
}

export interface ListenerLifecycle<C> {
  /** Idempotent: start for a config when not running it; stop on `null`; restart on a changed one. */
  apply(config: C | null): void
  stop(): void
  /** The BOUND port while listening, else null. Null until `onListening` reports, so it never
   *  advertises a port the listener asked for but never got. */
  port(): number | null
}

export function createListenerLifecycle<C>(opts: {
  /** The log tag: `[claude-watcher][<tag>] code=…`. */
  tag: string
  /** True when two configs are the same listener (so `apply` does nothing). */
  same: (a: C, b: C) => boolean
  start: (
    config: C,
    onListening: (port: number) => void,
    onError: (errno: string) => void
  ) => ListenerHandle
  log?: (message: string) => void
  /** Every state the listener passes through. */
  onState?: (state: ListenerState) => void
}): ListenerLifecycle<C> {
  const log = opts.log ?? ((message: string): void => console.warn(message))
  const report = opts.onState ?? ((): void => {})
  const prefix = `[claude-watcher][${opts.tag}]`
  let running: RunningListener<C> | null = null

  function stop(): void {
    const entry = running
    if (entry === null) return
    // Clear FIRST: a `close` that throws must still leave us stopped, or a restart would give up
    // half-way and every later `apply` would short-circuit against a listener that is gone.
    running = null
    try {
      entry.handle?.close()
    } catch {
      log(`${prefix} code=close_failed`)
    }
    log(`${prefix} code=stopped`)
    report('off')
  }

  function apply(config: C | null): void {
    if (config === null) {
      stop()
      report('off') // also after a failed bind, when there was no entry for `stop` to clear
      return
    }
    if (running !== null && opts.same(running.config, config)) return
    stop()
    const entry: RunningListener<C> = { config, handle: null, boundPort: null }
    running = entry
    report('starting')
    try {
      // The bind callback closes over `entry`, never over `running`, so a report that arrives
      // after a stop or a restart lands on the dead entry instead of reopening `port()` — and
      // says nothing, or the log would announce a listener the operator just turned off.
      entry.handle = opts.start(
        config,
        (port) => {
          entry.boundPort = port
          if (running !== entry) return
          log(`${prefix} code=listening port=${port}`)
          report('listening')
        },
        (errno) => {
          // Same dead-entry rule. The server already logged `listen_failed errno=`; here the
          // entry is dropped so the next `apply` — even with the same config — starts again.
          if (running !== entry) return
          running = null
          try {
            entry.handle?.close()
          } catch {
            log(`${prefix} code=close_failed`)
          }
          report(errno === 'EADDRINUSE' ? 'port_in_use' : 'failed')
        }
      )
    } catch {
      running = null
      log(`${prefix} code=listen_failed`)
      report('failed')
    }
  }

  return {
    apply,
    stop,
    port: () => running?.boundPort ?? null
  }
}
