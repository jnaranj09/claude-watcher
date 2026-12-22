// What a launch gets from the sessions MCP server (spec 2026-12-21 scripted sessions, "MCP
// server"): with `canSend` and the hook listener ours, its own token, the server's config and
// `send_to_session` pre-allowed; otherwise exactly the null pair. A failure never fails the launch,
// and a Reopen drops the replaced id's token and file first.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMcpConfigs } from '../goals/mcp/mcpConfigFile'
import { createSessionTokens, type SessionTokens } from '../mcp/sessionTokens'
import { sessionsSpawnExtras, type SessionsSpawnDeps } from './sessionsLaunch'
import type { SessionsGrant } from './sessionsTools'

const URL = 'http://127.0.0.1:9279/mcp/sessions'
const SEND_TOOL = 'mcp__claude-watcher-sessions__send_to_session'
const NONE = { mcpConfigPath: null, allowedTools: null }

const dirs: string[] = []
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'cw-sessionslaunch-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function spawnDeps(over: Partial<Omit<SessionsSpawnDeps, 'tokens'>> = {}): SessionsSpawnDeps & {
  tokens: SessionTokens<SessionsGrant>
  lines: string[]
  userData: string
} {
  const lines: string[] = []
  const userData = tempDir()
  return {
    hookListening: () => true,
    tokens: createSessionTokens<SessionsGrant>(),
    configs: createMcpConfigs({
      dir: () => userData,
      serverName: 'claude-watcher-sessions',
      area: 'sessions',
      log: (line) => lines.push(line),
      report: () => undefined
    }),
    url: URL,
    log: (line) => lines.push(line),
    lines,
    userData,
    ...over
  }
}

describe('sessionsSpawnExtras', () => {
  it('with canSend: a token for the session, the config file and send_to_session pre-allowed', () => {
    const d = spawnDeps()
    const mint = vi.spyOn(d.tokens, 'mint')
    const out = sessionsSpawnExtras(d, 's1', null, true)
    expect(out.allowedTools).toBe(SEND_TOOL)
    const path = out.mcpConfigPath ?? ''
    expect(existsSync(path)).toBe(true)
    const token = mint.mock.results[0]?.value as string
    expect(d.tokens.resolve(token)).toEqual({ sessionId: 's1' })
    // The file names the sessions server and its URL, the token in its header (never on argv).
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      mcpServers: {
        'claude-watcher-sessions': {
          type: 'http',
          url: URL,
          headers: { Authorization: `Bearer ${token}` }
        }
      }
    })
    expect(d.lines).toEqual([])
  })

  it('without canSend: exactly the null pair, no token and no file', () => {
    const d = spawnDeps()
    const mint = vi.spyOn(d.tokens, 'mint')
    expect(sessionsSpawnExtras(d, 's1', null, false)).toEqual(NONE)
    expect(mint).not.toHaveBeenCalled()
    expect(existsSync(join(d.userData, 'mcp'))).toBe(false)
  })

  it('with the hook listener not ours: the null pair and no token, with no log', () => {
    const d = spawnDeps({ hookListening: () => false })
    const mint = vi.spyOn(d.tokens, 'mint')
    expect(sessionsSpawnExtras(d, 's1', null, true)).toEqual(NONE)
    expect(mint).not.toHaveBeenCalled()
    expect(d.lines).toEqual([])
  })

  it('a refused config write gives the null pair and leaves no live token', () => {
    const d = spawnDeps({ configs: { write: () => null, remove: () => undefined } })
    const mint = vi.spyOn(d.tokens, 'mint')
    expect(sessionsSpawnExtras(d, 's1', null, true)).toEqual(NONE)
    expect(d.tokens.resolve(mint.mock.results[0]?.value as string)).toBeNull()
  })

  it('a throw while minting gives the null pair, logs the code only, and does not throw', () => {
    const d = spawnDeps()
    d.tokens.mint = () => {
      throw new Error('mint broke /secret/path')
    }
    const remove = vi.spyOn(d.configs, 'remove')
    expect(sessionsSpawnExtras(d, 's1', null, true)).toEqual(NONE)
    expect(d.lines).toEqual(['[claude-watcher][sessions] code=sessions_mcp_launch_failed'])
    expect(remove).toHaveBeenCalledWith('s1')
  })

  it('a throw after the file was written removes it and revokes the token', () => {
    const d = spawnDeps()
    const realWrite = d.configs.write
    let written: string | null = null
    d.configs.write = (id, token, url) => {
      written = realWrite(id, token, url)
      throw new Error('late')
    }
    const mint = vi.spyOn(d.tokens, 'mint')
    expect(sessionsSpawnExtras(d, 's1', null, true)).toEqual(NONE)
    expect(written).not.toBeNull()
    expect(readdirSync(join(d.userData, 'mcp'))).toEqual([])
    expect(d.tokens.resolve(mint.mock.results[0]?.value as string)).toBeNull()
  })

  it.each([true, false])(
    'a Reopen (canSend %s) revokes the replaced id’s token and removes its file first',
    (canSend) => {
      const d = spawnDeps()
      const mint = vi.spyOn(d.tokens, 'mint')
      const first = sessionsSpawnExtras(d, 'old', null, true)
      const oldToken = mint.mock.results[0]?.value as string
      sessionsSpawnExtras(d, 'new', 'old', canSend)
      expect(d.tokens.resolve(oldToken)).toBeNull()
      expect(existsSync(first.mcpConfigPath ?? '')).toBe(false)
    }
  )
})
