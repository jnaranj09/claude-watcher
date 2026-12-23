// How long the viewed Working terminal has shown nothing new (spec 2026-12-23 phone chat composer,
// machine M2; ADR 0007): once a tick the screen's signs are compared with the last ones. A run
// number drops a screen read that answers after the watch moved on. Never logs or sends a screen
// row.
import {
  CHAT_ACTIVITY_SETTLE_MS,
  CHAT_ACTIVITY_TICK_MS,
  CHAT_QUIET_MS
} from '../../shared/remote/chat'
import type { ScreenRead } from '../send/screenRead'
import { foldSigns, screenSigns, type SignsBase } from './screenSigns'

export interface ActivityWatch {
  start(terminalId: string): void
  stop(): void
}

export interface ActivityDeps {
  readScreen(terminalId: string, cb: (screen: ScreenRead | null) => void): void
  isWorking(terminalId: string): boolean
  timers: {
    now(): number
    setInterval(cb: () => void, ms: number): unknown
    clearInterval(h: unknown): void
  }
}

/** One Working stretch of the watched terminal. */
interface Watched {
  /** When the screen could first be read; null until then and after it could not. */
  since: number | null
  lastProof: number | null
  base: SignsBase | null
  size: string | null
  /** A change before this is the redraw of a resize. */
  settledAt: number
}

const watchedFrom = (lastProof: number | null): Watched => ({
  since: null,
  lastProof,
  base: null,
  size: null,
  settledAt: 0
})

function forget(w: Watched): null {
  w.since = null
  w.lastProof = null
  w.base = null
  return null
}

function resized(w: Watched, screen: ScreenRead, now: number): void {
  const size = `${screen.cols}x${screen.rows.length}`
  if (w.size !== null && size !== w.size) {
    w.base = null
    w.settledAt = now + CHAT_ACTIVITY_SETTLE_MS
  }
  w.size = size
}

/** Fold one screen into `w` and give `quietMs`: null when nothing can be told. */
function observe(w: Watched, screen: ScreenRead | null, now: number): number | null {
  if (screen === null) return forget(w)
  const signs = screenSigns(screen)
  if (signs === null) return forget(w)
  const since = (w.since ??= now)
  resized(w, screen, now)
  const folded = foldSigns(w.base, signs)
  w.base = folded.base
  if (folded.changed && now >= w.settledAt) w.lastProof = now
  if (w.lastProof !== null) return now - w.lastProof
  return now - since >= CHAT_QUIET_MS ? now - since : null
}

export function createActivityWatch(
  deps: ActivityDeps,
  send: (terminalId: string, quietMs: number | null) => void
): ActivityWatch {
  const { timers } = deps
  let timer: unknown = null
  let run = 0
  let reading = false
  /** Null while the card is not Working. */
  let watched: Watched | null = null
  /** The card was seen not Working: the next Working is a turn start, which is proof. */
  let idleSeen = false

  /** Forget the stretch and any read in flight. */
  function drop(): void {
    run += 1
    reading = false
    watched = null
  }

  function read(terminalId: string, w: Watched): void {
    const at = run
    reading = true
    deps.readScreen(terminalId, (screen) => {
      if (at !== run) return
      reading = false
      if (deps.isWorking(terminalId)) send(terminalId, observe(w, screen, timers.now()))
    })
  }

  function tick(terminalId: string): void {
    try {
      if (!deps.isWorking(terminalId)) {
        drop()
        idleSeen = true
        return
      }
      if (reading) return
      watched ??= watchedFrom(idleSeen ? timers.now() : null)
      read(terminalId, watched)
    } catch {
      // A throw here would be uncaught in main. The next tick tries again.
      reading = false
      console.warn('[claude-watcher][chat] code=activity_read_failed')
    }
  }

  function stop(): void {
    if (timer !== null) timers.clearInterval(timer)
    timer = null
    drop()
    idleSeen = false
  }

  return {
    start(terminalId) {
      stop()
      timer = timers.setInterval(() => tick(terminalId), CHAT_ACTIVITY_TICK_MS)
    },
    stop
  }
}
