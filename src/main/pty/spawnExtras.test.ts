// What a spawn adds to the claude command from goals and memory together: one system prompt (the
// question nudge, then the task block, then the memory index), one `--mcp-config` flag with each
// server's file (goals first) and one comma-joined `--allowedTools`; and the child env, with
// memory's var only while memory is on, for the launch's workspace (main's active one when it
// names none), and with claude's own auto memory forced off, forced on or left alone, as the
// `Claude's auto memory` setting says.
import { describe, it, expect, vi } from 'vitest'
import { composeClaudeCommand, QUESTION_FORMAT_PROMPT } from './claudeBin'
import { spawnExtras } from './spawnExtras'
import { NO_MEMORY_EXTRAS, type MemorySpawnExtras } from '../memory/memoryLaunch'
import type { GoalSpawnExtras } from '../goals/goalLaunch'
import type { ClaudeAutoMemory } from '../../shared/schemas/settings'
import { NO_FILES_EXTRAS, type FilesSpawnExtras } from '../files/filesLaunch'

const goal: GoalSpawnExtras = {
  appendPrompt: 'TASK BLOCK',
  mcpConfigPath: '/ud/mcp/goals.json',
  allowedTools: 'mcp__claude-watcher__mark_task_done',
  taskIds: ['t1', 't2']
}
const NO_GOAL: GoalSpawnExtras = {
  appendPrompt: null,
  mcpConfigPath: null,
  allowedTools: null,
  taskIds: []
}
const memory: MemorySpawnExtras = {
  appendPrompt: 'MEMORY INDEX',
  mcpConfigPath: '/ud/mcp/memory.json',
  allowedTools: 'mcp__claude-watcher-memory__memory_search,mcp__claude-watcher-memory__memory_get',
  pluginDir: null,
  env: { CLAUDE_WATCHER_MEMORY: '1' }
}
/** A session given the memory mod: no index, the mod's folder and its config env var. */
const memoryMod: MemorySpawnExtras = {
  ...memory,
  appendPrompt: null,
  pluginDir: '/m/watcher-memory',
  env: { CLAUDE_WATCHER_MEMORY: '1', CLAUDE_WATCHER_MEMORY_CONFIG: '/ud/mcp/memory.json' }
}

const LAUNCH = { cwd: '/work/app', workspaceId: 'w1' }
const BASE_ENV = { PATH: '/usr/bin', HOME: '/home/op' }

function extras(
  g: GoalSpawnExtras,
  m: MemorySpawnExtras,
  launch: { cwd: string; workspaceId: string | null } = LAUNCH,
  autoMemory: ClaudeAutoMemory = 'claude',
  env: Readonly<Record<string, string>> = BASE_ENV,
  bridgePluginDir: string | null = null
): ReturnType<typeof spawnExtras> {
  return spawnExtras({
    goal: g,
    memory: () => m,
    launch,
    activeWorkspaceId: () => 'active',
    autoMemory,
    env,
    bridgePluginDir
  })
}

/** The command fields alone. */
const fieldsOf = (
  g: GoalSpawnExtras,
  m: MemorySpawnExtras
): ReturnType<typeof spawnExtras>['fields'] => extras(g, m).fields

const base = {
  claudeCommand: 'claude',
  sessionId: 'aaaaaaaa-0000-4000-8000-000000000001',
  displayName: 'x',
  hookSettingsPath: null,
  model: null,
  permissionMode: null,
  effort: null,
  initialPrompt: null,
  resume: false
}

describe('spawnExtras command fields', () => {
  it('joins goals and memory into one prompt, two config paths and one tool list', () => {
    expect(fieldsOf(goal, memory)).toEqual({
      appendSystemPrompt: `${QUESTION_FORMAT_PROMPT}\n\nTASK BLOCK\n\nMEMORY INDEX`,
      mcpConfigPaths: ['/ud/mcp/goals.json', '/ud/mcp/memory.json'],
      allowedTools: `mcp__claude-watcher__mark_task_done,${memory.allowedTools ?? ''}`,
      pluginDirs: []
    })
  })

  it('hands the task block, its config and its tool on when memory adds nothing', () => {
    expect(fieldsOf(goal, NO_MEMORY_EXTRAS)).toEqual({
      appendSystemPrompt: `${QUESTION_FORMAT_PROMPT}\n\nTASK BLOCK`,
      mcpConfigPaths: ['/ud/mcp/goals.json'],
      allowedTools: 'mcp__claude-watcher__mark_task_done',
      pluginDirs: []
    })
  })

  it('hands memory on alone for a launch that is not from tasks', () => {
    expect(fieldsOf(NO_GOAL, memory)).toEqual({
      appendSystemPrompt: `${QUESTION_FORMAT_PROMPT}\n\nMEMORY INDEX`,
      mcpConfigPaths: ['/ud/mcp/memory.json'],
      allowedTools: memory.allowedTools,
      pluginDirs: []
    })
  })

  it('nothing from either gives the question prompt alone and no MCP flag in the command', () => {
    const fields = fieldsOf(NO_GOAL, NO_MEMORY_EXTRAS)
    expect(fields).toEqual({
      appendSystemPrompt: QUESTION_FORMAT_PROMPT,
      mcpConfigPaths: [],
      allowedTools: null,
      pluginDirs: []
    })
    const bare = composeClaudeCommand({ ...base, ...fields })
    expect(bare).not.toContain('--mcp-config')
    expect(bare).not.toContain('--allowedTools')
  })

  it('the command carries one --mcp-config flag followed by both files, and both tool lists', () => {
    const full = composeClaudeCommand({ ...base, ...fieldsOf(goal, memory) })
    expect(full.match(/--mcp-config/g)).toHaveLength(1)
    expect(full).toContain('/ud/mcp/goals.json')
    expect(full).toContain('/ud/mcp/memory.json')
    expect(full).toContain('--allowedTools')
    expect(full).toContain('mcp__claude-watcher-memory__memory_get')
    expect(full).toContain('MEMORY INDEX')
  })
})

describe('spawnExtras mod folders', () => {
  it("lists the bridge mod's folder when there is one, and none when there is not", () => {
    const withBridge = extras(goal, memory, LAUNCH, 'claude', BASE_ENV, '/m/watcher-bridge')
    expect(withBridge.fields.pluginDirs).toEqual(['/m/watcher-bridge'])
    expect(extras(goal, memory).fields.pluginDirs).toEqual([])
  })

  it('lists the bridge mod first and the memory mod second', () => {
    expect(
      extras(goal, memoryMod, LAUNCH, 'claude', BASE_ENV, '/m/watcher-bridge').fields.pluginDirs
    ).toEqual(['/m/watcher-bridge', '/m/watcher-memory'])
  })

  it('lists only the memory mod when the bridge mod was skipped', () => {
    expect(extras(goal, memoryMod).fields.pluginDirs).toEqual(['/m/watcher-memory'])
  })

  it('a memory mod session carries the config env var to the child', () => {
    expect(extras(NO_GOAL, memoryMod).env).toEqual({
      ...BASE_ENV,
      CLAUDE_WATCHER_MEMORY: '1',
      CLAUDE_WATCHER_MEMORY_CONFIG: '/ud/mcp/memory.json'
    })
  })

  it('a session without the memory mod composes the same command, byte for byte, as before it', () => {
    const fields = extras(goal, memory, LAUNCH, 'claude', BASE_ENV, '/m/watcher-bridge').fields
    expect(composeClaudeCommand({ ...base, hookSettingsPath: '/ud/hooks.json', ...fields })).toBe(
      composeClaudeCommand({
        ...base,
        hookSettingsPath: '/ud/hooks.json',
        appendSystemPrompt: `${QUESTION_FORMAT_PROMPT}\n\nTASK BLOCK\n\nMEMORY INDEX`,
        mcpConfigPaths: ['/ud/mcp/goals.json', '/ud/mcp/memory.json'],
        allowedTools: `mcp__claude-watcher__mark_task_done,${memory.allowedTools ?? ''}`,
        pluginDirs: ['/m/watcher-bridge']
      })
    )
  })
})

describe('spawnExtras env and workspace', () => {
  it("memory on: the child env carries the base env and memory's var", () => {
    expect(extras(NO_GOAL, memory).env).toEqual({ ...BASE_ENV, CLAUDE_WATCHER_MEMORY: '1' })
  })

  it("Claude's auto memory off: the env turns it off, with memory on or off", () => {
    expect(extras(NO_GOAL, memory, LAUNCH, 'off').env).toEqual({
      ...BASE_ENV,
      CLAUDE_WATCHER_MEMORY: '1',
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1'
    })
    expect(extras(NO_GOAL, NO_MEMORY_EXTRAS, LAUNCH, 'off').env).toEqual({
      ...BASE_ENV,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1'
    })
  })

  it("Claude's auto memory on: the env forces it on, over a base env that turned it off", () => {
    const env = { ...BASE_ENV, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }
    expect(extras(NO_GOAL, NO_MEMORY_EXTRAS, LAUNCH, 'on', env).env).toEqual({
      ...BASE_ENV,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0'
    })
  })

  it('Claude decides: the variable is left as the base env has it, set or not', () => {
    expect(extras(NO_GOAL, memory, LAUNCH, 'claude').env).not.toHaveProperty(
      'CLAUDE_CODE_DISABLE_AUTO_MEMORY'
    )
    const env = { ...BASE_ENV, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }
    expect(extras(NO_GOAL, memory, LAUNCH, 'claude', env).env).toEqual({
      ...env,
      CLAUDE_WATCHER_MEMORY: '1'
    })
  })

  it('memory off: the child env is the base env, with no memory var', () => {
    expect(extras(goal, NO_MEMORY_EXTRAS).env).toEqual(BASE_ENV)
  })

  it('the base env object is left as it was', () => {
    const env = { ...BASE_ENV }
    spawnExtras({
      goal,
      memory: () => memory,
      launch: LAUNCH,
      activeWorkspaceId: () => 'active',
      autoMemory: 'off',
      env,
      bridgePluginDir: null
    })
    expect(env).toEqual(BASE_ENV)
  })

  it("asks memory for the launch's folder and workspace", () => {
    const memoryFor = vi.fn(() => memory)
    spawnExtras({
      goal,
      memory: memoryFor,
      launch: LAUNCH,
      activeWorkspaceId: () => 'active',
      autoMemory: 'off',
      env: BASE_ENV,
      bridgePluginDir: null
    })
    expect(memoryFor).toHaveBeenCalledWith({
      cwd: '/work/app',
      workspaceId: 'w1',
      excludeTaskIds: ['t1', 't2']
    })
  })

  it('a task in the goal launch block is not repeated in the memory index', () => {
    const memoryFor = vi.fn<(target: { excludeTaskIds: readonly string[] }) => MemorySpawnExtras>(
      () => memory
    )
    for (const g of [goal, NO_GOAL]) {
      spawnExtras({
        goal: g,
        memory: memoryFor,
        launch: LAUNCH,
        activeWorkspaceId: () => 'active',
        autoMemory: 'claude',
        env: BASE_ENV,
        bridgePluginDir: null
      })
    }
    expect(memoryFor.mock.calls.map(([target]) => target.excludeTaskIds)).toEqual([
      ['t1', 't2'],
      []
    ])
  })

  it("a launch that names no workspace asks memory for main's active one", () => {
    const memoryFor = vi.fn(() => memory)
    spawnExtras({
      goal,
      memory: memoryFor,
      launch: { cwd: '/work/app', workspaceId: null },
      activeWorkspaceId: () => 'active',
      autoMemory: 'off',
      env: BASE_ENV,
      bridgePluginDir: null
    })
    expect(memoryFor).toHaveBeenCalledWith({
      cwd: '/work/app',
      workspaceId: 'active',
      excludeTaskIds: ['t1', 't2']
    })
  })
})

// The files feature (spec 2026-11-27 file transfer): its config third, its tool joined after
// memory's, and the uploads folder as the command's `--add-dir`.
describe('spawnExtras files', () => {
  const files: FilesSpawnExtras = {
    mcpConfigPath: '/ud/mcp/files.json',
    allowedTools: 'mcp__claude-watcher-files__send_to_phone',
    addDirs: ['/ud/uploads']
  }
  const withFiles = (
    g: GoalSpawnExtras,
    m: MemorySpawnExtras,
    f: FilesSpawnExtras
  ): ReturnType<typeof spawnExtras>['fields'] =>
    spawnExtras({
      goal: g,
      memory: () => m,
      files: f,
      launch: LAUNCH,
      activeWorkspaceId: () => 'active',
      autoMemory: 'claude',
      env: BASE_ENV,
      bridgePluginDir: null
    }).fields

  it('puts the files config third and joins its tool after the others, with commas', () => {
    const fields = withFiles(goal, memory, files)
    expect(fields.mcpConfigPaths).toEqual([
      '/ud/mcp/goals.json',
      '/ud/mcp/memory.json',
      '/ud/mcp/files.json'
    ])
    expect(fields.allowedTools).toBe(
      `mcp__claude-watcher__mark_task_done,${memory.allowedTools ?? ''},mcp__claude-watcher-files__send_to_phone`
    )
    expect(fields.addDirs).toEqual(['/ud/uploads'])
    const cmd = composeClaudeCommand({ ...base, ...fields })
    expect(cmd.match(/--mcp-config/g)).toHaveLength(1)
    expect(cmd).toContain(` --add-dir '/ud/uploads'`)
  })

  it('files alone: its config, its tool and the uploads folder', () => {
    expect(withFiles(NO_GOAL, NO_MEMORY_EXTRAS, files)).toEqual({
      appendSystemPrompt: QUESTION_FORMAT_PROMPT,
      mcpConfigPaths: ['/ud/mcp/files.json'],
      allowedTools: 'mcp__claude-watcher-files__send_to_phone',
      pluginDirs: [],
      addDirs: ['/ud/uploads']
    })
  })

  it('the uploads folder without the tool (hook listener not ours) adds no MCP flag', () => {
    const fields = withFiles(NO_GOAL, NO_MEMORY_EXTRAS, {
      mcpConfigPath: null,
      allowedTools: null,
      addDirs: ['/ud/uploads']
    })
    const cmd = composeClaudeCommand({ ...base, ...fields })
    expect(cmd).not.toContain('--mcp-config')
    expect(cmd).not.toContain('--allowedTools')
    expect(cmd).toContain(` --add-dir '/ud/uploads'`)
  })

  it('files off composes the same command, byte for byte, as no files part at all', () => {
    expect(
      composeClaudeCommand({
        ...base,
        ...withFiles(goal, memory, { ...NO_FILES_EXTRAS, addDirs: [] })
      })
    ).toBe(composeClaudeCommand({ ...base, ...fieldsOf(goal, memory) }))
  })
})
