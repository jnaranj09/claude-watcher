// Mid-run session-id change — keep the card, then adopt the new id.
//
// THE PROBLEM (observed 2026-08-05, claude 2.1.222): a claude process the app spawned as
// `claude --session-id <A>` can switch to a NEW session id <B> while the SAME process keeps
// running (a `/clear` and friends — the transcript file changes, the pty does not). Two
// things then went wrong:
//   1. the id switch fires a `SessionEnd` hook for <A>. `hookStatus` maps that to
//      `{ kind: 'removed' }`, so the reducer DELETED the card — while the pty was healthy.
//      The renderer then saw a launched terminal with no card and put it back in the
//      "Starting" group (boardStore `selectStartingTerminals`).
//   2. every later hook carries <B>, which the reducer never learned → `hook_unknown_id`
//      → dropped. Even a surviving card would have frozen at its last status.
//
// THE FIX, in two halves (both live here as injectable, Electron-free decisions;
// hub/sessionEngine.ts wires them into `onHookEvent`):
//
//   PART 1 — `sessionEndKeepsCard`. CLAUDE.md already declares removal STOP/EXIT-driven and
//   the SessionEnd hook merely "belt-and-suspenders". So a SessionEnd for a session whose pty
//   is STILL ALIVE is not a removal at all — it is an id change. Keep the card and remember
//   the terminal as an ORPHAN (a live launched pty whose bound session id went quiet).
//
//   PART 2 — `OrphanRegistry.claim`. When an UNKNOWN id posts a status hook, it may be the
//   same pty under its new id. Adopt the orphan's card ONLY under a proof narrow enough to
//   keep the Story-3.3 ship gate intact (external sessions must NEVER reach the board):
//     - the hook's `cwd` matches the orphan's cwd EXACTLY (blank cwd never matches), AND
//     - EXACTLY ONE orphan matches (an ambiguous match adopts nothing), AND
//     - that orphan's pty is still alive, AND
//     - the orphan was marked within `REBIND_WINDOW_MS`.
//   A manually-run `claude` in the same cwd during that window is the one false-positive the
//   heuristic admits; the single-match rule plus the window keep it narrow. Widening any of
//   the four conditions re-opens the ship gate — don't.
//
//   PART 2b — `claimByProcess`, the EXACT proof, tried BEFORE the heuristic (2026-09-01).
//   Claude 2.1.257 records each live process's CURRENT session id in
//   `~/.claude/sessions/<pid>.json` (pty/claudeSessionFile.ts). So when an unknown id posts,
//   ask each live launched terminal's process tree what id it now runs: a match IS the same
//   pty under its new id — no cwd, no window, no orphan record needed. That last point is
//   the fix for the freeze the heuristic could not survive: after a `/clear` the new id's
//   first accepted hook can come long after `REBIND_WINDOW_MS` (observed: 24 quiet minutes),
//   and the card then sat on its old id and status for hours. The heuristic stays as the
//   fallback for a claude that keeps no such record; when only its window refuses, it says
//   so (`onWindowRefusal`) so the freeze is at least diagnosable from the log.
//
//   AGENT VIEW (2026-10-06) — ← parks the conversation into a background job OUTSIDE the pty.
//   The records source (pty/claudeSessionFile.ts) lists a parked terminal by the job's current
//   id, so PART 2b adopts it unchanged. The agent list (still in the pty) sends Notifications
//   about OTHER agents under the terminal's old id, and a session started from the list shares
//   the cwd. Four guards keep them off the card:
//     - `isAgentListNotification` drops a list Notification under a parked card's id;
//     - a parked terminal's SessionEnd marks NO orphan (`keepCardOnLiveSessionEnd`);
//     - `claimUnlessParked`: an orphan marked before ← is never claimed while parked;
//     - `cwdFallbackMayAdopt`: a Notification never adopts through the cwd heuristic (after the
//       re-key the list's Notifications carry the old, now unknown id; the heuristic could hand
//       it another card in the same cwd that just ran `/clear`).
//
// NEVER LOG cwd (it leaks the filesystem layout) or any hook field — codes only.
// [.claude/rules/zod-boundaries.md; .claude/rules/state.md; CLAUDE.md "Removal is stop/exit-driven"]

import type { HookStatusChange } from '../c9watch/reducer'
import type { HookEvent } from '../../shared/schemas/hookEvent'
import { clearedSessionStatus } from './hookStatus'

/** A live app-launched pty whose bound session id stopped being the one claude reports. */
export interface OrphanedLaunch {
  /** The app's terminal id — the thing that actually survived the id change. */
  terminalId: string
  /** The session id the card is CURRENTLY keyed by (the one SessionEnd named). */
  sessionId: string
  /** The launch cwd, as reported by the SessionEnd hook. Blank means "unusable" (never matches). */
  cwd: string
  /** Epoch millis the orphan was recorded (injected clock at the call site). */
  orphanedAt: number
}

/** How long after an ignored SessionEnd a new id may still adopt the orphan's card.
 *  Sized from the observed gap: the incident's new id first posted a hook ~20s after the
 *  switch, so a few seconds is too tight. Long enough to cover a slow first turn, short
 *  enough that an unrelated manual `claude` in the same cwd rarely lands inside it. */
export const REBIND_WINDOW_MS = 5 * 60_000

const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** SEC-1 hardening: may a hook's unknown id become a card's id? Only a UUID — claude's own ids
 *  always are. The id rides the card into Past sessions and later into `claude --resume <id>`
 *  under a shell, so a forged hook must not plant anything else there. `composeClaudeCommand`
 *  shell-quotes it regardless; this keeps the forged value off the board in the first place.
 *  Not on `PastSessionIdSchema` — existence is the store's call there, by design. */
export function isAdoptableSessionId(id: string): boolean {
  return SESSION_UUID.test(id)
}

/** A launched terminal whose card may move to a new id, and which proof found it. */
export interface AdoptionTarget {
  terminalId: string
  sessionId: string
  proof: 'pid' | 'cwd'
}

/**
 * Which card may take `newSessionId`? The id check comes FIRST (SEC-1): a forged id never adopts
 * a card, and never reaches `byOrphan` — claiming an orphan uses it up, so a forged POST would
 * otherwise cost a real `/clear` its fallback. Then the exact pid proof, then the cwd heuristic.
 * `byProcess` / `byOrphan` are `claimByProcess` / `orphanRegistry.claim` (behind
 * `cwdFallbackMayAdopt` and `claimUnlessParked`), bound by hub/sessionEngine.ts.
 */
export function findAdoptionTarget(
  newSessionId: string,
  proofs: {
    byProcess(): { terminalId: string; sessionId: string } | null
    byOrphan(): { terminalId: string; sessionId: string } | null
    /** Card shell pane — true when a `claude` inside a card's shell pane records this id. That
     *  claude runs in the SAME folder as the card's, so the cwd heuristic would adopt it: a
     *  DISPROOF, checked before the orphan is claimed (a claim uses the orphan up). */
    byCompanion?: () => boolean
  },
  log: (message: string) => void
): AdoptionTarget | null {
  if (!isAdoptableSessionId(newSessionId)) {
    // Code only: the id is caller-controlled.
    log('[c9watch][hooks] path=(hook) code=hook_rebind_bad_id')
    return null
  }
  const byProcess = proofs.byProcess()
  if (byProcess !== null) return { ...byProcess, proof: 'pid' }
  if (proofs.byCompanion?.() === true) {
    log('[c9watch][hooks] path=(hook) code=hook_rebind_shell_pane_claude')
    return null
  }
  const orphan = proofs.byOrphan()
  if (orphan !== null) return { ...orphan, proof: 'cwd' }
  return null
}

/** The minimal launch-service surface Part 1 needs (structurally satisfied by `LaunchService`
 *  once `terminalIdFor` is added — see launchSession.ts). */
export interface RebindBindingSource {
  /** Reverse of `sessionIdFor`: which terminal is bound to this session id, if any. */
  terminalIdFor(sessionId: string): string | null
}

/** The minimal terminal-manager surface both parts need (satisfied by `TerminalManager.has`). */
export interface LiveTerminals {
  has(terminalId: string): boolean
}

/**
 * PART 1 — decide whether a `SessionEnd` must be IGNORED because the pty is still alive.
 *
 * Returns the terminalId whose card must be kept (the caller marks it as an orphan and skips
 * the removal), or `null` when the SessionEnd is a genuine removal and should be applied as
 * before (no binding, or the pty really is gone).
 *
 * Pure: no I/O, no logging, no clock.
 */
export function sessionEndKeepsCard(
  sessionId: string,
  launch: RebindBindingSource,
  live: LiveTerminals
): string | null {
  const terminalId = launch.terminalIdFor(sessionId)
  if (terminalId === null) return null // not an app launch (or its binding was already consumed)
  return live.has(terminalId) ? terminalId : null
}

/**
 * The whole SessionEnd step for a card whose pty may still be alive (sessionEngine calls this, then
 * removes the session only when it returns `false`). Kept → mark the orphan so the new id can
 * adopt it, and apply `clearedSessionStatus` to the OLD id: a /clear leaves claude at an empty
 * prompt and no SessionStart follows (claude refuses http hooks for it — ST-7).
 * Logs a code only — never the cwd or any hook field.
 */
export function keepCardOnLiveSessionEnd(
  evt: HookEvent,
  deps: {
    launch: RebindBindingSource
    live: LiveTerminals
    orphans: OrphanRegistry
    /** Agent view — the terminal's claude moved its conversation into a background job; no
     *  orphan then. */
    parked: (terminalId: string) => boolean
    now: number
    applyStatus: (sessionId: string, change: HookStatusChange) => void
    log: (message: string) => void
  }
): boolean {
  const terminalId = sessionEndKeepsCard(evt.session_id, deps.launch, deps.live)
  if (terminalId === null) return false
  if (!deps.parked(terminalId)) {
    deps.orphans.mark({
      terminalId,
      sessionId: evt.session_id,
      cwd: evt.cwd ?? '',
      orphanedAt: deps.now
    })
  }
  deps.log('[c9watch][hooks] path=(hook) code=hook_sessionend_pty_alive')
  const cleared = clearedSessionStatus(evt)
  if (cleared !== null) deps.applyStatus(evt.session_id, cleared)
  return true
}

/** The orphan registry surface. Keyed by terminalId — one live pty has at most one orphan
 *  record, and a repeat mark for the same terminal REPLACES it (the newest id change wins). */
export interface OrphanRegistry {
  /** Record (or refresh) an orphan. A blank `cwd` is still recorded — it just can never be
   *  claimed — so the entry's presence stays an accurate picture of what went quiet. */
  mark(orphan: OrphanedLaunch): void
  /**
   * PART 2 — the adoption decision. Returns the ONE orphan a hook from `cwd` may adopt, or
   * `null`. See the four conditions in the module header; all must hold.
   */
  claim(cwd: string, now: number, live: LiveTerminals): OrphanedLaunch | null
  /** Drop a terminal's orphan record (adopted, or the terminal died). Idempotent. */
  clear(terminalId: string): void
  /** Current record count (diagnostics / tests). */
  size(): number
}

/**
 * Build an orphan registry. `windowMs` is injectable so tests pin the boundary without a
 * fake clock; the caller passes `now` into `claim` (same inject-now() discipline as the
 * reducer and the board store).
 */
export interface OrphanRegistryOptions {
  /** Adoption window override (tests). Default `REBIND_WINDOW_MS`. */
  windowMs?: number
  /** Called when a live, cwd-matching orphan was refused by the WINDOW ALONE — the one
   *  refusal that leaves a healthy terminal with a frozen card. Diagnostics only; the caller
   *  logs a code (never the cwd). */
  onWindowRefusal?: (terminalId: string) => void
}

export function createOrphanRegistry(options: OrphanRegistryOptions = {}): OrphanRegistry {
  const windowMs = options.windowMs ?? REBIND_WINDOW_MS
  const onWindowRefusal = options.onWindowRefusal
  const orphans = new Map<string, OrphanedLaunch>()

  return {
    mark(orphan: OrphanedLaunch): void {
      orphans.set(orphan.terminalId, orphan)
    },

    claim(cwd: string, now: number, live: LiveTerminals): OrphanedLaunch | null {
      // A blank cwd carries no proof at all — fail closed rather than match everything.
      if (cwd.length === 0) return null

      const matches: OrphanedLaunch[] = []
      for (const orphan of orphans.values()) {
        if (orphan.cwd.length === 0 || orphan.cwd !== cwd) continue
        // A dead pty's card was already removed by the stop/exit path — never adopt it.
        if (!live.has(orphan.terminalId)) continue
        if (now - orphan.orphanedAt > windowMs) {
          onWindowRefusal?.(orphan.terminalId) // everything else matched — only time said no
          continue
        }
        matches.push(orphan)
        // Two candidates are already ambiguous; stop early and adopt nothing.
        if (matches.length > 1) return null
      }
      return matches[0] ?? null
    },

    clear(terminalId: string): void {
      orphans.delete(terminalId)
    },

    size(): number {
      return orphans.size
    }
  }
}

/** One live launched terminal and the session id its card is CURRENTLY keyed by
 *  (`LaunchService.bindings()`). */
export interface LaunchBinding {
  terminalId: string
  sessionId: string
}

/** The minimal terminal-manager surface Part 2b needs (satisfied by `TerminalManager.pidOf`):
 *  the PTY leader pid of a live terminal, or null once it is gone. */
export interface LaunchPids {
  pidOf(terminalId: string): number | null
}

/** Claude's own per-process records (satisfied by `ProcessSessionSource`,
 *  pty/claudeSessionFile.ts): the session ids recorded for the processes under a PTY leader. */
export interface ProcessSessionRecords {
  currentSessionIdsUnder(leaderPid: number): readonly string[]
}

/**
 * PART 2b — the EXACT adoption proof. Returns the live launched terminal whose process tree
 * claude now records as running `newSessionId` (with the id its card is currently keyed by,
 * so the caller can re-key it), or `null` when no launched process claims that id — which is
 * what an external session looks like, so the Story-3.3 ship gate holds.
 *
 * The records source lists only each terminal's OWN (outermost) claude — a nested `claude -p`
 * is never a proof (R18). EXACTLY ONE outermost claude, in exactly one terminal, must name the
 * id; zero or more than one is no pid proof, and the caller falls back to the cwd heuristic.
 *
 * A terminal ALREADY bound to `newSessionId` is never a match: re-keying a card onto its own
 * id would create it and then delete it. A dead pty is skipped without consulting the records
 * (its card is removed by the stop/exit path).
 *
 * Pure: no I/O, no logging, no clock — the records source does the reading.
 */
export function claimByProcess(
  newSessionId: string,
  launches: Iterable<LaunchBinding>,
  pids: LaunchPids,
  records: ProcessSessionRecords
): LaunchBinding | null {
  let match: LaunchBinding | null = null
  for (const launch of launches) {
    if (launch.sessionId === newSessionId) continue
    const leaderPid = pids.pidOf(launch.terminalId)
    if (leaderPid === null) continue
    const named = records.currentSessionIdsUnder(leaderPid).filter((id) => id === newSessionId)
    if (named.length === 0) continue
    // R18 — never adopt on ambiguity: two outermost claudes naming the id, or two terminals.
    if (named.length > 1 || match !== null) return null
    match = { terminalId: launch.terminalId, sessionId: launch.sessionId }
  }
  return match
}

/**
 * Agent view — is this a Notification the agent LIST sent about another agent? claude sends
 * those under the terminal's old id (drive runs 2026-10-06: `agent_completed`,
 * `agent_needs_input` for a session started from the list). One card = one session, so they
 * never move the card. `parkedAway(terminalId, sessionId)` is true when the terminal is parked
 * AND `sessionId` is not its job's current id — the job's OWN Notification (after the re-key the
 * card's id IS the job's id) is kept. Pure: the caller does the reading.
 */
export function isAgentListNotification(
  evt: HookEvent,
  deps: {
    launch: RebindBindingSource
    live: LiveTerminals
    parkedAway: (terminalId: string, sessionId: string) => boolean
  }
): boolean {
  if (evt.hook_event_name !== 'Notification') return false
  const terminalId = deps.launch.terminalIdFor(evt.session_id)
  if (terminalId === null || !deps.live.has(terminalId)) return false
  return deps.parkedAway(terminalId, evt.session_id)
}

/** The records surface the agent-view guards read (satisfied by `ProcessSessionSource`). */
export interface ParkedRecords extends ProcessSessionRecords {
  parkedUnder(leaderPid: number): boolean
}

/**
 * Is `sessionId` NOT the parked job of the terminal led by `leaderPid`? True only on POSITIVE
 * evidence: the terminal is parked AND a job id is readable AND `sessionId` differs. No readable
 * job id → false, so the job's own Notification is never dropped by a missing/torn record.
 */
export function parkedAwayFromJob(
  sessionId: string,
  leaderPid: number,
  records: ParkedRecords
): boolean {
  if (!records.parkedUnder(leaderPid)) return false
  const jobIds = records.currentSessionIdsUnder(leaderPid)
  return jobIds.length > 0 && !jobIds.includes(sessionId)
}

/**
 * May this event adopt a card through the cwd heuristic? Never a `Notification`: after a re-key
 * to a parked job, the agent list keeps sending them under the terminal's OLD (now unknown) id,
 * and the heuristic could hand that id ANOTHER card in the same folder that just ran `/clear`
 * (false Needs you on the wrong card). A real re-key starts with a prompt (`UserPromptSubmit`),
 * so no legitimate adoption is lost. The exact proof stays open to every event.
 */
export function cwdFallbackMayAdopt(evt: HookEvent): boolean {
  return evt.hook_event_name !== 'Notification'
}

/**
 * The cwd fallback never claims an orphan whose terminal is parked: an orphan marked by a
 * `/clear` just before ← would otherwise let a session started from the agent list (same cwd)
 * take the card within the window. The parked job is found by the exact proof instead.
 */
export function claimUnlessParked(
  orphan: OrphanedLaunch | null,
  parked: (terminalId: string) => boolean
): OrphanedLaunch | null {
  return orphan !== null && parked(orphan.terminalId) ? null : orphan
}

/**
 * Card shell pane — does a `claude` inside one of the card shell panes record `newSessionId`?
 * `companionTerminalIds` are the live companions (`<parent>:shell`); a gone pty is skipped. Pure,
 * like `claimByProcess`: the records source does the reading.
 */
export function namedByShellPane(
  newSessionId: string,
  companionTerminalIds: Iterable<string>,
  pids: LaunchPids,
  records: ProcessSessionRecords
): boolean {
  for (const terminalId of companionTerminalIds) {
    const leaderPid = pids.pidOf(terminalId)
    if (leaderPid === null) continue
    if (records.currentSessionIdsUnder(leaderPid).includes(newSessionId)) return true
  }
  return false
}
