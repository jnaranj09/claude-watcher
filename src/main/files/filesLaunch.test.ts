// What a launch gets from the files feature (spec 2026-11-27 file transfer §1 and §2): the uploads
// folder as an `--add-dir` root while the phone remote feature is on, and, while the hook listener
// is ours too, its own token, the files server's config and `send_to_phone` pre-allowed. A files
// failure never fails the launch, and never takes the uploads folder away while the feature is on.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMcpConfigs } from '../goals/mcp/mcpConfigFile'
import { createSessionTokens, type SessionTokens } from '../mcp/sessionTokens'
import { NO_FILES_EXTRAS, filesSpawnExtras, type FilesSpawnDeps } from './filesLaunch'
import type { FilesGrant } from './filesTools'

const URL = 'http://127.0.0.1:9279/mcp/files'
const UPLOADS = '/u/uploads'

const dirs: string[] = []
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'cw-fileslaunch-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function spawnDeps(over: Partial<Omit<FilesSpawnDeps, 'tokens'>> = {}): FilesSpawnDeps & {
  tokens: SessionTokens<FilesGrant>
  lines: string[]
  userData: string
} {
  const lines: string[] = []
  const userData = tempDir()
  return {
    enabled: () => true,
    hookListening: () => true,
    tokens: createSessionTokens<FilesGrant>(),
    configs: createMcpConfigs({
      dir: () => userData,
      serverName: 'claude-watcher-files',
      area: 'files',
      log: (line) => lines.push(line),
      report: () => undefined
    }),
    url: URL,
    uploadsRoot: () => UPLOADS,
    log: (line) => lines.push(line),
    lines,
    userData,
    ...over
  }
}

describe('filesSpawnExtras', () => {
  it('with the feature on: a token, the config, send_to_phone pre-allowed and the uploads root', () => {
    const on = spawnDeps()
    const mint = vi.spyOn(on.tokens, 'mint')
    const out = filesSpawnExtras(on, 's1', null)
    expect(out.allowedTools).toBe('mcp__claude-watcher-files__send_to_phone')
    expect(out.addDirs).toEqual([UPLOADS])
    expect(existsSync(out.mcpConfigPath ?? '')).toBe(true)
    expect(on.tokens.resolve(mint.mock.results[0]?.value as string)).toEqual({ sessionId: 's1' })
    expect(on.lines).toEqual([])
  })

  it('with the hook listener not ours: no config and no tools, but still the uploads root', () => {
    const on = spawnDeps({ hookListening: () => false })
    const mint = vi.spyOn(on.tokens, 'mint')
    expect(filesSpawnExtras(on, 's1', null)).toEqual({
      mcpConfigPath: null,
      allowedTools: null,
      addDirs: [UPLOADS]
    })
    expect(mint).not.toHaveBeenCalled()
    expect(existsSync(join(on.userData, 'mcp'))).toBe(false)
    // The hook port down is already on screen (`ServerHealthBanner`): no log per launch.
    expect(on.lines).toEqual([])
  })

  it('with the feature off: nothing at all', () => {
    const off = spawnDeps({ enabled: () => false })
    const mint = vi.spyOn(off.tokens, 'mint')
    expect(filesSpawnExtras(off, 's1', null)).toEqual(NO_FILES_EXTRAS)
    expect(NO_FILES_EXTRAS).toEqual({ mcpConfigPath: null, allowedTools: null, addDirs: [] })
    expect(mint).not.toHaveBeenCalled()
  })

  it('a refused config write leaves no token, and keeps the uploads root', () => {
    const on = spawnDeps({ configs: { write: () => null, remove: () => undefined } })
    const mint = vi.spyOn(on.tokens, 'mint')
    expect(filesSpawnExtras(on, 's1', null)).toEqual({
      mcpConfigPath: null,
      allowedTools: null,
      addDirs: [UPLOADS]
    })
    expect(on.tokens.resolve(mint.mock.results[0]?.value as string)).toBeNull()
  })

  it('a throw after the token and file are made leaves neither, logs a code, keeps the root', () => {
    const base = spawnDeps()
    const written: string[] = []
    const on = spawnDeps({
      configs: {
        write: (sessionId, token, url) => {
          const path = base.configs.write(sessionId, token, url)
          if (path !== null) written.push(path)
          throw new Error('boom')
        },
        remove: base.configs.remove
      }
    })
    const mint = vi.spyOn(on.tokens, 'mint')
    expect(filesSpawnExtras(on, 's1', null)).toEqual({
      mcpConfigPath: null,
      allowedTools: null,
      addDirs: [UPLOADS]
    })
    expect(written).toHaveLength(1)
    expect(existsSync(written[0] ?? '')).toBe(false)
    expect(readdirSync(join(base.userData, 'mcp'))).toEqual([])
    expect(on.tokens.resolve(mint.mock.results[0]?.value as string)).toBeNull()
    expect(on.lines).toEqual(['[claude-watcher][files] code=files_launch_failed'])
  })

  it('a throwing hook-listener check still keeps the uploads root, with a code', () => {
    const on = spawnDeps({
      hookListening: () => {
        throw new Error('gone')
      }
    })
    expect(filesSpawnExtras(on, 's1', null)).toEqual({
      mcpConfigPath: null,
      allowedTools: null,
      addDirs: [UPLOADS]
    })
    expect(on.lines).toEqual(['[claude-watcher][files] code=files_launch_failed'])
  })

  it('a throwing feature switch launches with nothing, with a code', () => {
    const on = spawnDeps({
      enabled: () => {
        throw new Error('store gone')
      }
    })
    const mint = vi.spyOn(on.tokens, 'mint')
    expect(filesSpawnExtras(on, 's1', null)).toEqual(NO_FILES_EXTRAS)
    expect(mint).not.toHaveBeenCalled()
    expect(on.lines).toEqual(['[claude-watcher][files] code=files_launch_failed'])
  })

  it('revokes the token and config of the session a Reopen replaces, even with the feature off', () => {
    let enabled = true
    const on = spawnDeps({ enabled: () => enabled })
    const mint = vi.spyOn(on.tokens, 'mint')
    const first = filesSpawnExtras(on, 's0', null)
    const oldToken = mint.mock.results[0]?.value as string
    enabled = false
    expect(filesSpawnExtras(on, 's1', 's0')).toEqual(NO_FILES_EXTRAS)
    expect(on.tokens.resolve(oldToken)).toBeNull()
    expect(existsSync(first.mcpConfigPath ?? '')).toBe(false)
  })

  it("a write to one launch's empty addDirs never adds a root to a later launch", () => {
    const off = spawnDeps({ enabled: () => false })
    filesSpawnExtras(off, 's1', null).addDirs.push('/leak')
    expect(filesSpawnExtras(off, 's2', null).addDirs).toEqual([])
    expect(Object.isFrozen(NO_FILES_EXTRAS.addDirs)).toBe(true)
  })
})
