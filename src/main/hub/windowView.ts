// The desktop window as the SessionHub sees it (spec 2026-11-25 §1): a `WindowPort`. The hub holds
// at most one, from the window's `ready-to-show` (`hub.attachWindow`) to its `closed`
// (`hub.detachWindow`), and pushes every board delta, alert and launch request through it: the
// board on `CH.watchEvents`, the cold-load signal on `CH.watchStatus`, and the rest on their own
// `CH.*` channels. With no port attached those pushes are dropped; the session truth stays in the
// hub.
//
// The webContents is captured once: after `closed` even the `webContents` getter throws.
import type { BrowserWindow } from 'electron'
import type { Channel } from '../../shared/ipc/contract'

export interface WindowPort {
  /** Push to the renderer. A destroyed window drops it. */
  send(channel: Channel, payload: unknown): void
  /** Restore + show + focus: a notification click (UX-12) or the Quit guard, never a session event. */
  raise(): void
  isDestroyed(): boolean
  /** The window has the OS focus (UX-13: no alert for the session on screen). */
  isFocused(): boolean
}

export function createWindowView(window: BrowserWindow): WindowPort {
  const wc = window.webContents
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
