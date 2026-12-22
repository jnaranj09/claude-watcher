// Story 4.1 (FR-13) — centralized clean teardown (SM-3 = 0 orphans).
//
// The ONE function that tears down EVERY owned session on the app-quit path.
// Extracted here (not inline in index.ts) so it is unit-testable in the
// `main-unit` (node) project WITHOUT importing Electron — mirrors `shipGate.ts`
// and `enrichDelta.ts` as the extract-for-unit-coverage precedent.
//
// What it does:
//   -1. `quitExtractor()` — the scripted-send core is disposed (every send in flight settles, no
//      more writes); memory's save queue stops for good, and a running save call (a
//      detached `claude -p` process group) gets its SIGKILL at once (R17). FIRST, so the archive's
//      ends below queue nothing new, and before anything that could cost the call its kill (the
//      app exits with no timer left to send it). Contained: a throw logs a code.
//   0. `archiveLiveSessions()` — Past sessions (D-3): a quit is a pty exit the operator caused,
//      so every live launched session is ARCHIVED. It runs before step 1 because that disposes each
//      pty's exit listener before the kill (no onExit, so the pty-exit archive never runs), and
//      step 2 drops the routing each archive needs. Contained: a throw logs a code, the quit
//      goes on.
//   1. `terminalManager.destroyAll()` — tears down EVERY owned terminal via the
//      EXISTING `terminalManager.teardown` ordering (port.close() THEN pty.kill(),
//      idempotent + never-throws; architecture.md:554). REUSE, do NOT reimplement.
//   2. `clearTerminalOwners()` — the hub forgets its per-terminal state (`hub.clearTerminals`: the
//      desktop size and the shell-companion entries). The dependency keeps its old name.
//
// (Story 6.4: the c9watch feed — and its `feed.stop()` step here — is RETIRED. The
// native session engine spawns no long-lived child; the hook HTTP listener is closed
// by `hub.dispose()` on the window's `closed` (window/createWindow.ts), not on this quit path.)
//
// B-1/M-2 HARD CONSTRAINT (FROZEN #1 / the highest-priority rule):
//   Teardown stops PTYs EXPLICITLY IN MAIN (terminalManager.destroyAll → port.close()
//   THEN pty.kill()). It NEVER relies on a renderer FocusedSession/EmbeddedTerminal
//   unmount to kill the PTYs. The order is STOP FIRST, then (if any) unmount. See
//   src/renderer/src/App.tsx:~199-203 for the M-2 one-way mount-latch WARNING that
//   guards against the B-1 incidental-unmount path; the App.launch.test.tsx B-1
//   regression test is the guardrail that MUST stay green unchanged.
//
// SIGHUP-before-exit race (DEFERRED — not closed by 4-1): the term.kill()→app.exit()
// orphan race (deferred-work.md:11) lives ONLY on the Story-0.1 smoke-harness path
// (src/main/index.ts) where `app.exit()` is forced synchronously after `term?.kill()`
// so the Wayland smoke runner does not hang. The FR-13 quit path (before-quit →
// teardownAllSessions → Electron normal quit) does NOT call app.exit() synchronously
// after the kills — Electron proceeds with its normal quit sequence — so the race is
// NOT reachable here. Deferred explicitly.
//
// [Source: story 4.1 Tasks 1-3; AC #1/#3/#5; FR-13; architecture.md:554/:588;
//  src/main/c9watch/shipGate.ts (extract-for-unit-coverage precedent);
//  FROZEN #1/#2/#3; .claude/rules/ipc.md; .claude/rules/zod-boundaries.md]

import type { TerminalManager } from '../pty/terminalManager'

/** Minimal seam so the unit test can inject + assert without importing Electron. */
export interface TeardownDeps {
  /**
   * Dispose the scripted-send core (every send in flight settles, no more writes), then memory
   * (phase 2) — `Extractor.quit`: start no more saves, SIGKILL a running save call's group.
   * Called FIRST, before the archive. Required, so neither quit path can forget to wire it.
   */
  quitExtractor: () => void
  /**
   * Past sessions (D-3) — archive every bound launched session (index.ts → `archiveBoundSessions`,
   * launchRemoval.ts). Called right after `quitExtractor`, before the terminals are destroyed and before the owners
   * are cleared. Required, so neither quit path can forget to wire it.
   */
  archiveLiveSessions: () => void
  /** The ONE app-global terminal manager (null if never constructed — quit early). */
  terminalManager: TerminalManager | null
  /**
   * The hub forgets what it holds per terminal. In production this is `hub.clearTerminals()`;
   * in tests it is a spy. Called AFTER the manager tears down all terminals so no entry for an
   * already-destroyed terminal is left dangling.
   */
  clearTerminalOwners: () => void
}

/**
 * Tear down EVERY owned session on the app-quit path (FR-13, SM-3 = 0 orphans).
 *
 * Call from `app.on('before-quit', () => teardownAllSessions(deps))` so it runs on
 * EVERY quit (`app.quit()`, `window-all-closed → app.quit()`, tray-menu Quit).
 *
 * Idempotent + never-throws: `terminalManager.destroyAll()` is itself idempotent +
 * never-throws, so a second call (e.g. if `before-quit` fires more than once) is a
 * safe no-op.
 *
 * B-1/M-2: this is the STOP that happens FIRST, in MAIN, BEFORE any renderer unmount.
 * Never called from the renderer; never triggered by a React component teardown.
 *
 * @param deps Injectable seam (production: live registries; tests: fakes/spies).
 */
export function teardownAllSessions(deps: TeardownDeps): void {
  // -1. The send core is disposed (sends in flight settle) and memory's running save call dies
  //     now, while the app is still here to signal it (lifecycle/quitFirstStep.ts).
  try {
    deps.quitExtractor()
  } catch {
    console.warn('[claude-watcher][quit] code=quit_extractor_failed')
  }

  // 0. Past sessions (D-3) — archive every live session while its pty, its card and its owner
  //    routing all still exist. NEVER let it cost the quit: a throw is contained and logged by
  //    CODE only (the error can quote a path or a name), and the teardown below always runs.
  try {
    deps.archiveLiveSessions()
  } catch {
    console.warn('[claude-watcher][quit] code=quit_archive_failed')
  }

  // 1. Stop every owned terminal. port.close() THEN pty.kill() ordering is INSIDE
  //    terminalManager.destroyAll() → teardown() — REUSE it, do NOT reimplement.
  //    B-1/M-2: this is the explicit-main-stop; it runs BEFORE any renderer unmount.
  deps.terminalManager?.destroyAll()

  // 2. The hub forgets its per-terminal state now that all terminals are destroyed. The later
  //    window.on('closed') teardown then finds nothing to stop (idempotent convergence).
  deps.clearTerminalOwners()
}
