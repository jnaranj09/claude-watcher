// The desktop window as the SessionHub sees it (spec 2026-11-25 §1): a `WindowPort`. The hub holds
// at most one, from the window's `ready-to-show` (`hub.attachWindow`) to its `closed`
// (`hub.detachWindow`), and pushes every board delta, alert and launch request through it: the
// board on `CH.watchEvents`, the cold-load signal on `CH.watchStatus`, and the rest on their own
// `CH.*` channels. With no port attached those pushes are dropped; the session truth stays in the
// hub.
//
// Reload recovery (spec §1): on every `did-finish-load` (the first load, a reload) and after
// `render-process-gone` (the crashed page reloads, which finishes a load again) the view sends
// `CH.watchSnapshot` (the board and the live terminals) and then `CH.watchStatus
// { reconnecting: false }`. The caller builds the view right after creating the window, before the
// page loads: the first load usually ends before `ready-to-show` (the hub's `attachWindow`), and
// the view sends straight to the webContents, so the snapshot never waits for the attach.
//
// The webContents is captured once: after `closed` even the `webContents` getter throws.
import type { BrowserWindow } from 'electron'
import { CH, type Channel, type WatchSnapshotPayload } from '../../shared/ipc/contract'
import { WatchStatusSchema } from '../../shared/schemas/watchDelta'

export interface WindowPort {
  /** Push to the renderer. A destroyed window drops it. */
  send(channel: Channel, payload: unknown): void
  /** Restore + show + focus: a notification click (UX-12) or the Quit guard, never a session event. */
  raise(): void
  isDestroyed(): boolean
  /** The window has the OS focus (UX-13: no alert for the session on screen). */
  isFocused(): boolean
}

/** A crashed page reloads at most this many times within the window below. */
export const CRASH_RELOADS_MAX = 3
export const CRASH_WINDOW_MS = 60_000

export function createWindowView(
  window: BrowserWindow,
  snapshot: () => WatchSnapshotPayload | null,
  now: () => number = Date.now
): WindowPort {
  const wc = window.webContents
  const sendLoadState = (): void => {
    if (wc.isDestroyed()) return
    const payload = snapshot()
    // A snapshot that failed its schema was logged at source; the status still goes, so the
    // skeleton clears and the renderer keeps what it has.
    if (payload !== null) wc.send(CH.watchSnapshot, payload)
    wc.send(CH.watchStatus, WatchStatusSchema.parse({ reconnecting: false }))
  }
  wc.on('did-finish-load', sendLoadState)
  const crashes: number[] = []
  wc.on('render-process-gone', (_event, details) => {
    console.warn(`[claude-watcher][hub] code=render_process_gone reason=${details.reason}`)
    // A clean exit is the page closing on purpose. Anything else reloads the page: the ptys live in
    // main, and the load's `did-finish-load` sends the snapshot. A page that crashes again and
    // again stops after CRASH_RELOADS_MAX within CRASH_WINDOW_MS instead of looping.
    if (details.reason === 'clean-exit' || wc.isDestroyed()) return
    const at = now()
    while (crashes.length > 0 && at - (crashes[0] ?? at) > CRASH_WINDOW_MS) crashes.shift()
    if (crashes.length >= CRASH_RELOADS_MAX) {
      console.error('[claude-watcher][hub] code=render_crash_loop')
      return
    }
    crashes.push(at)
    wc.reload()
  })
  return {
    send: (channel, payload) => {
      if (!wc.isDestroyed()) wc.send(channel, payload)
    },
    raise: () => {
      if (window.isDestroyed()) return
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    },
    isDestroyed: () => wc.isDestroyed(),
    isFocused: () => !wc.isDestroyed() && !window.isDestroyed() && window.isFocused()
  }
}
