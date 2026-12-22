// The command and env of ONE claude spawn, after the registrar resolved claude and built the base
// env (`rawClaudeSpawn`, ipc/registerLaunchIpc.ts). It lives here, not inline in the registrar,
// because the registrar is only reachable through Electron's ipc: a test can reach this, so the
// mod folders, the goals, files, sessions and memory parts and the order they are asked in each
// have a test. Order: the hook channel token (a Reopen's old one revoked first), then the bridge
// mod (its env var goes into `env`), then the Reopen carry of the memory goal and the planner
// record (both before goals), then goals (links the tasks to the minted id), then files, then
// sessions, then memory (inside `spawnExtras`), then the hook settings file.
import type { ClaudeVersion } from '../../shared/launch/claudeVersion'
import type { ModSkipReason } from '../../shared/schemas/contextIpc'
import type { ClaudeAutoMemory } from '../../shared/schemas/settings'
import type { GoalLaunch, GoalSpawnExtras } from '../goals/goalLaunch'
import type { HookChannel } from '../hooks/hookChannel'
import type { HookSettingsFiles } from '../hooks/hookSettingsFile'
import type { MemorySpawnExtras } from '../memory/memoryLaunch'
import type { FilesSpawnExtras } from '../files/filesLaunch'
import type { SessionsSpawnExtras } from '../send/sessionsLaunch'
import { applyBridgeMod } from '../mods/bridgeModSpawn'
import { composeClaudeCommand, loginShellRun } from './claudeBin'
import type { ClaudeLaunchFlags, LaunchServiceOptions } from './launchSession'
import { spawnExtras } from './spawnExtras'

export interface ClaudeSpawnDeps {
  /** The login shell every spawn runs claude under (`$SHELL -l -c`). */
  shell: string
  /** SEC-6: THIS process holds the hook port. */
  hookListening: () => boolean
  /** The app's hook channel (`hooks/hookChannel.ts`): one token per spawn, minted only while the
   *  hook port is ours; a Reopen revokes the replaced id's token. */
  hookChannel: Pick<HookChannel, 'mint' | 'revoke'>
  /** The per-session hook settings files: a Reopen deletes the replaced id's. */
  hookSettingsFiles: Pick<HookSettingsFiles, 'remove'>
  /** The bridge mod (spec 2026-10-18 §1.1): read at spawn time. */
  bridgeMod: {
    installedDir: () => string | null
    claudeVersion: () => ClaudeVersion | null
    hookPort: number
    onSkip: (sessionId: string, reason: ModSkipReason) => void
  }
  /** A planner spawn records that `sessionId` plans `goalId` (`GoalsStore.notePlanner`). Pass only
   *  a minted id and an existing goal id. Never throws. */
  notePlanner: (sessionId: string, goalId: string) => void
  /** A Reopen: `newId` joins `previousId`'s memory-goal family (`GoalsStore.carrySessionGoal`).
   *  Pass only minted ids. Never throws. */
  carrySessionGoal: (previousId: string, newId: string) => void
  goalSpawnExtras: (
    sessionId: string,
    goalLaunch: GoalLaunch | null,
    resume: boolean,
    previousSessionId: string | null
  ) => GoalSpawnExtras
  memorySpawnExtras: (
    sessionId: string,
    launch: {
      cwd: string
      workspaceId: string
      excludeTaskIds: readonly string[]
      resume: boolean
    },
    previousSessionId: string | null
  ) => MemorySpawnExtras
  /** The files part (`files/filesLaunch.ts` `filesSpawnExtras`): the uploads folder (in the hook
   *  settings file, else `--add-dir`), and the files server's config and tool. Absent: no files part, and the command
   *  is what it was before files existed. `undefined` is allowed so a caller passes its own
   *  optional seam straight through. */
  filesSpawnExtras?:
    | ((sessionId: string, previousSessionId: string | null) => FilesSpawnExtras)
    | undefined
  /** The sessions part (`send/sessionsLaunch.ts` `sessionsSpawnExtras`): the sessions server's
   *  config and `send_to_session` for a spawn whose launch can send. Absent: no sessions part, and
   *  the command is what it was before scripted sessions existed. */
  sessionsSpawnExtras?:
    | ((
        sessionId: string,
        previousSessionId: string | null,
        canSend: boolean
      ) => SessionsSpawnExtras)
    | undefined
  /** A resume spawn: memory records where the transcript ends now when the session has no save
   *  row (`Extractor.resumed`), so its history is never saved. Never throws. */
  memoryResumed: (sessionId: string, workspaceId: string) => void
  activeWorkspaceId: () => string
  claudeAutoMemory: () => ClaudeAutoMemory
  /** The `--settings` file for `sessionId`'s channel `token`, listing `addDirs` (the uploads
   *  folder) as `permissions.additionalDirectories`, or null (no token, SEC-6, a refused write). */
  hookSettingsPath: (
    sessionId: string,
    token: string | null,
    addDirs: readonly string[]
  ) => string | null
  log: (line: string) => void
}

export interface ClaudeSpawnRequest {
  sessionId: string
  displayName: string
  flags: ClaudeLaunchFlags
  initialPrompt: string | null
  resume: boolean
  goalLaunch: GoalLaunch | null
  previousSessionId: string | null
  launch: { cwd: string; workspaceId: string | null }
  /** The launch's `Can send to sessions` (R12: read off the durable override on every spawn).
   *  Absent = false. */
  canSend?: boolean
  /** The resolved claude (`resolveClaudeOnDisk`). */
  claudeCommand: string
  /** The base child env (`buildPtyEnv`, claude's folder first in PATH). The bridge mod's var is
   *  written into it. */
  env: Record<string, string>
}

/** The files part of this spawn, or undefined when the app gives none. Its own function because
 *  inlining the optional call adds a branch to `claudeSpawnCommand`, which sits at ESLint's
 *  `complexity: 10`: keep it out of line. */
function filesPart(
  deps: Pick<ClaudeSpawnDeps, 'filesSpawnExtras'>,
  sessionId: string,
  previousSessionId: string | null
): FilesSpawnExtras | undefined {
  return deps.filesSpawnExtras?.(sessionId, previousSessionId)
}

/** The sessions part of this spawn, or undefined when the app gives none; out of line for the same
 *  reason as `filesPart`. A Reopen drops the replaced id's token and file inside it. */
function sessionsPart(
  deps: Pick<ClaudeSpawnDeps, 'sessionsSpawnExtras'>,
  request: Pick<ClaudeSpawnRequest, 'sessionId' | 'previousSessionId' | 'canSend'>
): SessionsSpawnExtras | undefined {
  return deps.sessionsSpawnExtras?.(
    request.sessionId,
    request.previousSessionId,
    request.canSend === true
  )
}

/** The hook settings file, and the folders still left for `--add-dir`. The settings file lists
 *  the folders (`hooks/hookSettingsFile.ts`: claude asks its trust question for every `--add-dir`
 *  folder at every launch, and none for one in the file), so with a file the flag is dropped.
 *  With no file (no token, SEC-6, a refused write) `--add-dir` stays: the session still gets the
 *  folder, and claude asks. */
function settingsAndDirs(
  deps: Pick<ClaudeSpawnDeps, 'hookSettingsPath'>,
  sessionId: string,
  hookToken: string | null,
  addDirs: readonly string[] = []
): { hookSettingsPath: string | null; addDirs: readonly string[] } {
  const hookSettingsPath = deps.hookSettingsPath(sessionId, hookToken, addDirs)
  return { hookSettingsPath, addDirs: hookSettingsPath === null ? addDirs : [] }
}

export function claudeSpawnCommand(
  deps: ClaudeSpawnDeps,
  request: ClaudeSpawnRequest
): { file: string; args: string[]; env: Record<string, string> } {
  const { sessionId, previousSessionId, env } = request

  // The hook channel (T-D13): the one secret the hook URL and the mod's report URL carry. A Reopen
  // (and a resume of the terminal) is a new spawn: the replaced id's token and file go first, and
  // this spawn mints its own.
  if (previousSessionId !== null) {
    deps.hookChannel.revoke(previousSessionId)
    deps.hookSettingsFiles.remove(previousSessionId)
  }
  const hookToken = deps.hookListening() ? deps.hookChannel.mint({ sessionId }) : null

  // The bridge mod: its folder (handed to spawnExtras, which lists it for `--plugin-dir`) plus
  // the report URL in the env, or a reason Context shows.
  // FAIL OPEN: a skip launches the session exactly as before the mod existed.
  const bridgePluginDir = applyBridgeMod({
    sessionId,
    env,
    channelToken: hookToken,
    installedDir: deps.bridgeMod.installedDir,
    version: deps.bridgeMod.claudeVersion,
    hookPort: deps.bridgeMod.hookPort,
    onSkip: deps.bridgeMod.onSkip,
    log: deps.log
  })

  // A Reopen (a previous id, no resume), plain, worker or planner, carries the memory goal and the
  // planner record to the new id; a planner then records that it plans its goal. Both before
  // goals, so everything the spawn adds already sees the new id. A dev StrictMode double mount
  // re-spawns the same way and carries again; both ids join one family.
  if (previousSessionId !== null && !request.resume) {
    deps.carrySessionGoal(previousSessionId, sessionId)
  }
  if (request.goalLaunch?.kind === 'planner') {
    deps.notePlanner(sessionId, request.goalLaunch.goalId)
  }

  // Goals: a session started from tasks gets them as context (its tasks are linked to THIS
  // minted id first). Every non-planner launch gets the goals server; only `mark_task_done` is
  // pre-allowed, and only when the operator chose it.
  const goal = deps.goalSpawnExtras(
    sessionId,
    request.goalLaunch,
    request.resume,
    previousSessionId
  )
  // Files: the uploads folder while the phone remote feature is on, and `send_to_phone` while the
  // hook listener is ours too (a Reopen's old token and config file go first).
  const files = filesPart(deps, sessionId, previousSessionId)
  // Sessions: `send_to_session` for a launch with `Can send to sessions` while the hook listener is
  // ours (a Reopen's old token and config file go first).
  const sessions = sessionsPart(deps, request)
  // Memory: the memory tools for this launch with either the folder's index (no recall) or the
  // `watcher-memory` mod folder and its config var (recall: the mod sends the index as a section,
  // so the command carries none), or nothing at all (memory off, hook port not ours, database
  // closed, a failure). Joined with goals and files, with the child env and the operator's choice
  // for claude's own auto memory, in pty/spawnExtras.ts.
  const extras = spawnExtras({
    goal,
    // A resume tells memory so (P3-C28): the conversation keeps the system prompt of its first
    // request, so the index the mod sends in its first window never reaches the model.
    // A resume of a session with no save row starts its save at the transcript's end, in the
    // spawn's resolved workspace.
    memory: (target) => {
      if (request.resume) deps.memoryResumed(sessionId, target.workspaceId)
      return deps.memorySpawnExtras(
        sessionId,
        { ...target, resume: request.resume },
        previousSessionId
      )
    },
    files,
    sessions,
    launch: request.launch,
    activeWorkspaceId: deps.activeWorkspaceId,
    autoMemory: deps.claudeAutoMemory(),
    env,
    bridgePluginDir
  })

  // The token goes in the settings file and the mod's env, never on argv. Used by neither, it is
  // revoked. The uploads folder goes in the settings file too (`settingsAndDirs`).
  const { hookSettingsPath, addDirs } = settingsAndDirs(
    deps,
    sessionId,
    hookToken,
    extras.fields.addDirs
  )
  if (hookToken !== null && hookSettingsPath === null && bridgePluginDir === null) {
    deps.hookChannel.revoke(sessionId)
  }

  // Composed in claudeBin.ts. Name-sync adds `-n <name>` so claude runs under the operator's
  // name instead of generating its own title, `--settings <file>` carries the hook block
  // WITHOUT touching the operator's project, and `--append-system-prompt` injects the
  // deterministic-attention question-format nudge (DA-4; probe-verified GO), plus the task
  // block of a session started from goal tasks and, for a session without recall, the memory
  // index, with each server's `--mcp-config` file and tools, one `--plugin-dir` per mod
  // (the bridge mod first, then `watcher-memory` when the session gets recall). The uploads
  // folder (phone remote feature on) rides the settings file, or `--add-dir` when there is none.
  // Run by `loginShellRun`: a non-POSIX login shell (fish) never parses it.
  const run = loginShellRun(
    deps.shell,
    composeClaudeCommand({
      claudeCommand: request.claudeCommand,
      sessionId,
      displayName: request.displayName,
      hookSettingsPath,
      ...extras.fields,
      addDirs,
      model: request.flags.model,
      permissionMode: request.flags.permissionMode,
      effort: request.flags.effort,
      // A template launch's filled-in prompt arrives here (it rode the durable launch recipe from
      // `launchService.launch`), only on the first spawn: `mintSpawn` passes null on a Reopen.
      // A launch with no prompt composes the same command as before.
      initialPrompt: request.initialPrompt,
      // Past sessions (D-1) — a resume composes `claude --resume <id>` instead (claudeBin.ts
      // keeps `-n` (R3) and drops the template flags and the positional prompt for that form).
      resume: request.resume
    })
  )
  return { file: deps.shell, args: run.args, env: { ...extras.env, ...run.env } }
}

/** What a spawn runs claude with: the resolved claude and the base child env, made fresh for each
 *  spawn (the registrar's `resolveClaudeOnDisk` and `buildPtyEnv`). */
export interface ClaudeToolchain {
  claudeCommand: string
  env: Record<string, string>
}

/** The launch service's `spawn` factory (`LaunchServiceOptions.spawn`): every argument the service
 *  read off the durable override reaches this spawn's request as it is, `canSend` included (R12:
 *  first spawn, Reopen and resume alike), so a resumed launch that can send gets its sessions
 *  part. The registrar passes its toolchain; a test reaches the whole path from here. */
export function launchSpawnFactory(
  deps: ClaudeSpawnDeps,
  toolchain: () => ClaudeToolchain
): LaunchServiceOptions['spawn'] {
  return (
    sessionId,
    displayName,
    flags,
    initialPrompt,
    resume,
    goalLaunch,
    previousSessionId,
    launch,
    canSend
  ) =>
    claudeSpawnCommand(deps, {
      sessionId,
      displayName,
      flags,
      initialPrompt,
      resume,
      goalLaunch,
      previousSessionId,
      launch,
      canSend,
      ...toolchain()
    })
}
