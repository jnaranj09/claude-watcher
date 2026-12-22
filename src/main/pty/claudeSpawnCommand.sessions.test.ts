// The sessions part of one claude spawn (spec 2026-12-21 scripted sessions, ruling R12): asked with
// this spawn's minted id, the id a Reopen replaces and the launch's `canSend`, after files and
// before memory; its config goes last of the `--mcp-config` files and its tool last of
// `--allowedTools`. A launch that cannot send composes the command it did before.
import { describe, expect, it } from 'vitest'
import { NO_MEMORY_EXTRAS } from '../memory/memoryLaunch'
import { createHookChannel } from '../hooks/hookChannel'
import {
  claudeSpawnCommand,
  type ClaudeSpawnDeps,
  type ClaudeSpawnRequest
} from './claudeSpawnCommand'

const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const PREV = 'aaaaaaaa-0000-4000-8000-000000000000'
const SEND_TOOL = 'mcp__claude-watcher-sessions__send_to_session'
const SESSIONS = { mcpConfigPath: '/data/mcp/s.json', allowedTools: SEND_TOOL }

function spawnDeps(over: Partial<ClaudeSpawnDeps>): ClaudeSpawnDeps {
  return {
    shell: '/bin/sh',
    hookListening: () => true,
    hookChannel: createHookChannel(() => 'd'.repeat(64)),
    hookSettingsFiles: { remove: () => undefined },
    bridgeMod: {
      installedDir: () => null,
      claudeVersion: () => null,
      hookPort: 1,
      onSkip: () => undefined
    },
    notePlanner: () => undefined,
    carrySessionGoal: () => undefined,
    goalSpawnExtras: () => ({
      appendPrompt: null,
      mcpConfigPath: '/data/mcp/g.json',
      allowedTools: null,
      taskIds: []
    }),
    memorySpawnExtras: () => ({ ...NO_MEMORY_EXTRAS, env: {} }),
    memoryResumed: () => undefined,
    activeWorkspaceId: () => 'w1',
    claudeAutoMemory: () => 'claude',
    hookSettingsPath: () => '/data/hooks.json',
    log: () => undefined,
    ...over
  }
}

function spawnRequest(over: Partial<ClaudeSpawnRequest>): ClaudeSpawnRequest {
  return {
    sessionId: SID,
    displayName: 'orchestrator',
    flags: { model: null, permissionMode: null, effort: null },
    initialPrompt: null,
    resume: false,
    goalLaunch: null,
    previousSessionId: null,
    launch: { cwd: '/work', workspaceId: 'w1' },
    claudeCommand: '/opt/claude',
    env: {},
    ...over
  }
}

describe('claudeSpawnCommand: the sessions part', () => {
  it.each([
    ['a first spawn', null],
    ['a Reopen', PREV]
  ])('%s asks with its ids and canSend, after files and before memory', (_, previous) => {
    const calls: string[] = []
    const d = spawnDeps({
      filesSpawnExtras: () => {
        calls.push('files')
        return { mcpConfigPath: '/data/mcp/f.json', allowedTools: 'files_tool', addDirs: [] }
      },
      sessionsSpawnExtras: (sessionId, previousSessionId, canSend) => {
        calls.push(`sessions ${sessionId} ${previousSessionId ?? 'none'} ${String(canSend)}`)
        return SESSIONS
      },
      memorySpawnExtras: () => {
        calls.push('memory')
        return { ...NO_MEMORY_EXTRAS, env: {} }
      }
    })
    const out = claudeSpawnCommand(d, spawnRequest({ previousSessionId: previous, canSend: true }))
    expect(calls).toEqual(['files', `sessions ${SID} ${previous ?? 'none'} true`, 'memory'])
    expect(out.args[2]).toContain(
      ` --mcp-config '/data/mcp/g.json' '/data/mcp/f.json' '/data/mcp/s.json' --allowedTools 'files_tool,${SEND_TOOL}'`
    )
  })

  it('a request without canSend asks with false', () => {
    const seen: boolean[] = []
    const d = spawnDeps({
      sessionsSpawnExtras: (_id, _prev, canSend) => {
        seen.push(canSend)
        return { mcpConfigPath: null, allowedTools: null }
      }
    })
    claudeSpawnCommand(d, spawnRequest({}))
    expect(seen).toEqual([false])
  })

  it('a sessions part that adds nothing composes the same command as no sessions part', () => {
    const without = claudeSpawnCommand(spawnDeps({}), spawnRequest({}))
    const off = claudeSpawnCommand(
      spawnDeps({ sessionsSpawnExtras: () => ({ mcpConfigPath: null, allowedTools: null }) }),
      spawnRequest({ canSend: false })
    )
    expect(off).toEqual(without)
  })
})
