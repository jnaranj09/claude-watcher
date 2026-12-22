// The per-spawn link of `Can send to sessions` (F18 final review F4): the launch service reads
// `canSend` off the durable override (R12), its spawn factory (`launchSpawnFactory`, the one the
// registrar uses) hands it to `claudeSpawnCommand`, and the app's sessions dep
// (`sessionsSpawnLink`, the one `index.ts` builds) mints the sessions token. Real launch service,
// real token store; the hook settings, goals, memory and the mod are faked off.
import { describe, expect, it, vi, type MockInstance } from 'vitest'
import { NO_MEMORY_EXTRAS } from '../memory/memoryLaunch'
import { createHookChannel } from '../hooks/hookChannel'
import { createSessionTokens } from '../mcp/sessionTokens'
import { launchSpawnFactory, type ClaudeSpawnDeps } from '../pty/claudeSpawnCommand'
import { createLaunchService, type LaunchRequest } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { sessionsSpawnLink } from './sessionsLaunch'
import type { SessionsGrant } from './sessionsTools'

const RESUMED = 'dddddddd-0000-4000-8000-000000000001'
const SEND_TOOL = 'mcp__claude-watcher-sessions__send_to_session'

function launchPath(): {
  launch: (req: LaunchRequest) => { sessionId: string; args: string }
  mint: MockInstance
} {
  const tokens = createSessionTokens<SessionsGrant>()
  const mint = vi.spyOn(tokens, 'mint')
  const spawnDeps: ClaudeSpawnDeps = {
    shell: '/bin/bash',
    hookListening: () => true,
    hookChannel: createHookChannel(),
    hookSettingsFiles: { remove: () => undefined },
    bridgeMod: {
      installedDir: () => null,
      claudeVersion: () => null,
      hookPort: 29279,
      onSkip: () => undefined
    },
    notePlanner: () => undefined,
    carrySessionGoal: () => undefined,
    goalSpawnExtras: () => ({
      appendPrompt: null,
      mcpConfigPath: null,
      allowedTools: null,
      taskIds: []
    }),
    memorySpawnExtras: () => ({ ...NO_MEMORY_EXTRAS, env: {} }),
    sessionsSpawnExtras: sessionsSpawnLink({
      hookListening: () => true,
      tokens,
      configs: { write: (id) => `/data/mcp/${id}.json`, remove: () => undefined },
      url: 'http://127.0.0.1:29279/mcp/sessions',
      log: () => undefined
    }),
    memoryResumed: () => undefined,
    activeWorkspaceId: () => 'w1',
    claudeAutoMemory: () => 'claude',
    hookSettingsPath: () => null,
    log: () => undefined
  }
  let n = 0
  const service = createLaunchService({
    launchedSet: createLaunchedSet(),
    isDirectory: () => true,
    spawn: launchSpawnFactory(spawnDeps, () => ({ claudeCommand: '/opt/claude', env: {} })),
    newTerminalId: () => `link-${++n}`
  })
  return {
    mint,
    launch: (req) => {
      const { terminalId } = service.launch(req)
      const minted = service.mintSpawn(terminalId)
      expect(minted).not.toBeNull()
      return {
        sessionId: minted?.sessionId ?? '',
        args: (minted?.spawn.args ?? []).join(' ')
      }
    }
  }
}

describe('Can send to sessions on each spawn', () => {
  it('a resumed canSend launch mints a sessions token on its spawn and pre-allows the tool', () => {
    const path = launchPath()
    const spawned = path.launch({
      cwd: '/work/b',
      name: 'orchestrator',
      resumeSessionId: RESUMED,
      canSend: true
    })
    expect(spawned.sessionId).toBe(RESUMED)
    expect(path.mint).toHaveBeenCalledWith({ sessionId: RESUMED })
    expect(spawned.args).toContain(SEND_TOOL)
  })

  it('a plain launch mints no sessions token and has no send tool', () => {
    const path = launchPath()
    const spawned = path.launch({ cwd: '/work/b', name: 'plain' })
    expect(path.mint).not.toHaveBeenCalled()
    expect(spawned.args).not.toContain(SEND_TOOL)
  })
})
