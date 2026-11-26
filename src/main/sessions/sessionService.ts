import type { SessionHub } from '../hub/sessionHub'
import type { TerminalManager } from '../pty/terminalManager'
import type { LaunchService } from '../pty/launchSession'
import type { PastSessionsStore } from '../persistence/pastSessions'
import type { ShellCompanionRegistry } from '../pty/shellCompanion'
import {
  deleteTerminalSession,
  stopTerminalAndRemoveBound,
  type RemovalReason
} from '../pty/launchRemoval'
import { stopCompanionOfEndedParent } from '../ipc/terminalOpenCases'

// The session actions that more than one caller drives (the renderer's IPC handlers, and the
// remote commands): archive, delete, rename, seen. The input is ALREADY parsed by the caller's
// own boundary; these functions never parse and never log a value.
export interface SessionServiceDeps {
  getHub: () => SessionHub | null
  getTerminalManager: () => TerminalManager | null
  getPastSessionsStore: () => PastSessionsStore | null
  getLaunchService: () => LaunchService | null
  getShellCompanions: () => ShellCompanionRegistry | null
}

function removeSession(
  deps: SessionServiceDeps,
  reason: RemovalReason
): (sessionId: string) => void {
  return (sessionId) => deps.getHub()?.removeLaunched(sessionId, reason)
}

// Explicit "Archive"/Stop from the board: stop the pty, archive the card.
export function archiveSession(deps: SessionServiceDeps, terminalId: string): void {
  const terminalManager = deps.getTerminalManager()
  if (terminalManager === null) throw new Error('terminal manager not initialized')
  stopTerminalAndRemoveBound(
    terminalId,
    undefined,
    terminalManager,
    deps.getLaunchService(),
    removeSession(deps, 'archive')
  )
  stopCompanionOfEndedParent(terminalId, terminalManager, deps.getShellCompanions())
}

// Explicit Delete: stop the pty, drop the card AND any history record for it. The decision is
// `deleteTerminalSession` (launchRemoval.ts, unit-tested); the sessionId is only a hint.
export function deleteSession(
  deps: SessionServiceDeps,
  terminalId: string,
  sessionId: string | null
): void {
  const terminalManager = deps.getTerminalManager()
  if (terminalManager === null) throw new Error('terminal manager not initialized')
  deleteTerminalSession(
    terminalId,
    sessionId,
    terminalManager,
    deps.getLaunchService(),
    removeSession(deps, 'delete'),
    (id) => {
      deps.getPastSessionsStore()?.remove(id)
    }
  )
  stopCompanionOfEndedParent(terminalId, terminalManager, deps.getShellCompanions())
}

// An unknown id is NOT an error: the reducer logs `rename_unknown_id` and emits nothing.
export function renameSession(deps: SessionServiceDeps, id: string, name: string): void {
  deps.getHub()?.renameLaunched(id, name)
}

// The reducer's markSeen guard makes a stale seen harmless.
export function markSessionSeen(deps: SessionServiceDeps, id: string): void {
  deps.getHub()?.seenLaunched(id)
}

// A terminal id main knows: its pty is live, or it is dead but still has its launch recipe (a dead
// pane Archive or Delete still works on it). Anything else is not a session terminal.
export function knowsSessionTerminal(deps: SessionServiceDeps, terminalId: string): boolean {
  if (deps.getTerminalManager()?.has(terminalId) === true) return true
  return deps.getLaunchService()?.peekSpawnOverride(terminalId) != null
}

/** The four actions plus `knowsTerminal`, bound to `deps`: what the remote commands reach
 *  (`ApiContext.sessionService`). Its callers are not the window, which clears its own terminal
 *  entry after the desktop's Archive and Delete; so `onTerminalGone` tells the window after a stop. */
export function createSessionService(
  deps: SessionServiceDeps,
  onTerminalGone?: (terminalId: string) => void
): {
  knowsTerminal(terminalId: string): boolean
  archive(terminalId: string): void
  delete(terminalId: string, sessionId: string | null): void
  rename(id: string, name: string): void
  seen(id: string): void
} {
  return {
    knowsTerminal: (terminalId) => knowsSessionTerminal(deps, terminalId),
    archive: (terminalId) => {
      archiveSession(deps, terminalId)
      onTerminalGone?.(terminalId)
    },
    delete: (terminalId, sessionId) => {
      deleteSession(deps, terminalId, sessionId)
      onTerminalGone?.(terminalId)
    },
    rename: (id, name) => renameSession(deps, id, name),
    seen: (id) => markSessionSeen(deps, id)
  }
}
