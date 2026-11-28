// The files server's token and `--mcp-config` file follow a card on `/clear` and go with it (spec
// 2026-11-27 file transfer §2), like the goals and memory ones (cardState.test.ts).
import { describe, expect, it, vi, type Mock } from 'vitest'
import { createFilesMcp, type FilesMcp } from '../files/filesMcp'
import { dropCardState, moveCardState } from './cardState'

function stubs(): Parameters<typeof moveCardState>[0] {
  const pair = (): { rebind: Mock; forget: Mock } => ({ rebind: vi.fn(), forget: vi.fn() })
  return {
    pendingTitles: pair(),
    sessionSetup: pair(),
    hookChannel: { rebind: vi.fn(), revoke: vi.fn() },
    hookSettingsFiles: { rebind: vi.fn(), remove: vi.fn() },
    goals: null,
    tokens: { rebind: vi.fn(), revoke: vi.fn() },
    proposals: { rebind: vi.fn(), clear: vi.fn() },
    mcpConfigs: { rebind: vi.fn(), remove: vi.fn() },
    memoryTokens: { rebind: vi.fn(), revoke: vi.fn() },
    memoryConfigs: { rebind: vi.fn(), remove: vi.fn() },
    memoryActivity: pair(),
    memoryRecall: pair(),
    memoryStore: null,
    memoryCommands: null,
    memoryExtract: null,
    log: () => undefined
  }
}

function files(): FilesMcp {
  return createFilesMcp({
    dir: () => '/nonexistent',
    report: () => undefined,
    offers: () => null,
    folderOf: () => null,
    terminalIdFor: () => null,
    phonePaired: () => false,
    log: () => undefined
  })
}

function bundle(mcp: FilesMcp): NonNullable<Parameters<typeof moveCardState>[0]['files']> {
  return {
    tokens: mcp.tokens,
    configs: { rebind: vi.fn(), remove: vi.fn() },
    offers: { rebind: vi.fn(), drop: vi.fn() },
    uploads: { rebind: vi.fn() }
  }
}

describe('card state and the files state', () => {
  it('a /clear moves the files token, config file, offers and uploads to the new id', () => {
    const mcp = files()
    const token = mcp.tokens.mint({ sessionId: 'old' })
    const f = bundle(mcp)
    moveCardState({ ...stubs(), files: f }, 'old', 'new')
    expect(mcp.tokens.resolve(token)).toEqual({ sessionId: 'new' })
    expect(f.configs.rebind).toHaveBeenCalledWith('old', 'new')
    expect(f.offers.rebind).toHaveBeenCalledWith('old', 'new')
    expect(f.uploads.rebind).toHaveBeenCalledWith('old', 'new')
  })

  it('a removed card revokes the token, deletes the config file and drops its offers', () => {
    const mcp = files()
    const token = mcp.tokens.mint({ sessionId: 's1' })
    const f = bundle(mcp)
    dropCardState({ ...stubs(), files: f }, 's1')
    expect(mcp.tokens.resolve(token)).toBeNull()
    expect(f.configs.remove).toHaveBeenCalledWith('s1')
    expect(f.offers.drop).toHaveBeenCalledWith('s1')
  })

  it('a drop leaves the uploads alone (an archived session keeps them)', () => {
    const f = bundle(files())
    dropCardState({ ...stubs(), files: f }, 's1')
    expect(f.uploads).toEqual({ rebind: expect.any(Function) })
    expect(f.uploads.rebind).not.toHaveBeenCalled()
  })

  it('without a files bundle, a move and a drop still run', () => {
    const deps = stubs()
    moveCardState(deps, 'a', 'b')
    dropCardState(deps, 'b')
    expect(deps.tokens.revoke).toHaveBeenCalledWith('b')
  })
})
