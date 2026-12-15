// `CH.terminalOpen` and `CH.terminalStop` (spec 2026-11-25 §2): which of the four cases an open is,
// and the spawn the case needs; and what a stop does to a session terminal versus a plain shell. Extracted from registerTerminalIpc.ts so it is unit-testable without Electron (the
// launchMint.ts / shellCompanion.ts precedent); the IPC handler only attaches the window sink and
// pushes the dead-terminal signal this answers.
//
//   (a) a LIVE terminal                       → attach. Nothing spawns, nothing mints.
//   (b) a dead session terminal that still    → main respawns it with a FRESH mint (a consumed
//       has its launch recipe                   `--session-id` is never re-used), through
//                                               `spawnForOpen`'s launch branch, then attaches.
//   (c) a shell companion, or a `#terminals`  → spawn a plain `$SHELL` as before (desktop only).
//       plain-shell host
//   (d) anything else                         → refused: the pane goes dead (exit code 1).
import { HOST_TERMINAL_ID_PREFIX } from '../../shared/schemas/terminal'
import type { LaunchMintSource } from '../pty/launchMint'
import type { MintedLaunchSpawn } from '../pty/launchSession'
import {
  spawnForOpen,
  stopCompanionAfterParentStop,
  type ShellCompanionRegistry
} from '../pty/shellCompanion'
import type { TerminalManager } from '../pty/terminalManager'

/** The size a plain shell spawns at: the renderer's first fit() resizes it at once. */
export const SHELL_SPAWN_SIZE = { cols: 80, rows: 24 } as const

/** What the handler does next: `attach` a window sink to the now-live terminal; `refused` (case d)
 *  answers the pane `exit 1`; `spawn_failed` needs nothing more (the manager's own `onExit` already
 *  pushed the dead-terminal signal). */
export type TerminalOpenOutcome = 'attach' | 'refused' | 'spawn_failed'

export interface TerminalOpenDeps {
  manager: Pick<TerminalManager, 'has' | 'spawn'>
  launch: LaunchMintSource | null
  companions: Pick<ShellCompanionRegistry, 'cwdFor'> | null
  /** `hub.spawnMinted`: spawn a minted launch, synthesize its card, push the binding. Null without
   *  a hub (smoke mode builds none, and opens no launched terminal there). */
  spawnMinted: ((terminalId: string, minted: MintedLaunchSpawn) => boolean) | null
  /** `hub.consumeFirstOpen`: true once for a terminal main spawned that no window has opened yet. */
  firstOpen?: ((terminalId: string) => boolean) | null
}

export function openTerminalCase(terminalId: string, deps: TerminalOpenDeps): TerminalOpenOutcome {
  const { manager, launch, companions, spawnMinted } = deps
  // The first open of a terminal `launchAndSpawn` spawned: live → attach (a); dead before its first
  // mount (or its spawn failed) → a dead pane, NEVER a respawn: that would start a new claude
  // without anyone seeing why the first one died. Only a terminal that had a reader may respawn
  // below (case b).
  const first = deps.firstOpen?.(terminalId) ?? false
  if (manager.has(terminalId)) return 'attach' // (a)
  if (first) return 'refused'
  const { minted, spawnOverride } = spawnForOpen(terminalId, manager, launch, companions)
  if (minted !== null) {
    // (b) a dead session terminal's recipe, freshly minted.
    if (spawnMinted === null) return 'refused'
    return spawnMinted(terminalId, minted) ? 'attach' : 'spawn_failed'
  }
  return openShell(terminalId, spawnOverride, manager)
}

/** (c) a shell companion (`spawnOverride` = its folder) or a plain-shell host; anything else is (d). */
function openShell(
  terminalId: string,
  spawnOverride: Parameters<TerminalManager['spawn']>[1] | undefined,
  manager: Pick<TerminalManager, 'spawn'>
): TerminalOpenOutcome {
  if (spawnOverride === undefined && !terminalId.startsWith(HOST_TERMINAL_ID_PREFIX)) {
    return 'refused' // (d)
  }
  const { cols, rows } = SHELL_SPAWN_SIZE
  return manager.spawn(terminalId, spawnOverride ?? {}, cols, rows) ? 'attach' : 'spawn_failed'
}

export interface TerminalStopDeps {
  manager: Pick<TerminalManager, 'detach' | 'stop'>
  /** The terminal has a launch recipe: a session terminal (cases a and b), not a plain shell. */
  isSession: boolean
}

/**
 * A window mount is done reading `terminalId`. A SESSION terminal only loses that mount's reader
 * (`detach`, named by the mount's `openToken`): its pty ends only on Archive, Delete, claude
 * exiting or quit, so this never kills it and never archives its card. A plain shell (case c) has
 * nobody to outlive: closing its pane ends it, unless the token is stale (a superseded mount).
 * A tokenless stop names no reader, so a session terminal keeps them all.
 */
export function stopTerminalCase(
  terminalId: string,
  openToken: string | undefined,
  deps: TerminalStopDeps
): void {
  if (openToken !== undefined) deps.manager.detach(terminalId, openToken)
  if (!deps.isSession) deps.manager.stop(terminalId, openToken)
}

/**
 * A session terminal's pty ended (its own exit, Archive or Delete): its shell companion goes with
 * it. The parent is gone from the manager by now, so this is never the stale-token no-op.
 */
export function stopCompanionOfEndedParent(
  parentTerminalId: string,
  manager: Pick<TerminalManager, 'has'>,
  companions: Pick<ShellCompanionRegistry, 'stopFor'> | null
): void {
  if (companions !== null) stopCompanionAfterParentStop(parentTerminalId, true, manager, companions)
}
