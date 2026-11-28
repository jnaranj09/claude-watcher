// The two file-path channels (spec 2026-11-27 §3): check which candidates are files, open one.
// Arguments are untrusted: parsed at the boundary, a bad one throws.
import { describe, it, expect, vi } from 'vitest'
import { CH } from '../../shared/ipc/contract'
import type { FileOpenDeps } from '../links/filePaths'
import { registerFilePathIpc } from './registerFilePathIpc'
import type { TrustedIpc } from './trustedIpc'

type Handler = (event: unknown, raw?: unknown) => unknown

function rig(): { handlers: Map<string, Handler>; deps: FileOpenDeps } {
  const handlers = new Map<string, Handler>()
  const ipc = { handle: (c: string, h: Handler) => handlers.set(c, h), on: vi.fn() }
  const deps: FileOpenDeps = {
    folderOf: () => '/w',
    home: '/h',
    isFile: (p) => p === '/w/a.ts' || p === '/w/c.ts',
    isRunnable: async () => false,
    openPath: vi.fn(async () => ''),
    showItemInFolder: vi.fn(),
    log: vi.fn()
  }
  registerFilePathIpc(ipc as unknown as TrustedIpc, deps)
  return { handlers, deps }
}

describe('registerFilePathIpc', () => {
  it('registers exactly the two path channels', () => {
    expect([...rig().handlers.keys()].sort()).toEqual([CH.pathCheck, CH.pathOpen].sort())
  })

  it('path:check returns the indexes of existing files', () => {
    const { handlers } = rig()
    expect(
      handlers.get(CH.pathCheck)?.({}, { terminalId: 't', candidates: ['a.ts', 'b.ts', 'c.ts'] })
    ).toEqual([0, 2])
  })

  it('path:open returns the openFilePath answer', async () => {
    const { handlers, deps } = rig()
    expect(await handlers.get(CH.pathOpen)?.({}, { terminalId: 't', text: 'a.ts:3' })).toEqual({
      ok: true,
      how: 'opened'
    })
    expect(deps.openPath).toHaveBeenCalledWith('/w/a.ts')
    expect(await handlers.get(CH.pathOpen)?.({}, { terminalId: 't', text: 'zz.ts' })).toEqual({
      ok: false,
      code: 'file_not_found'
    })
  })

  it('a bad argument throws and touches nothing', async () => {
    const { handlers, deps } = rig()
    expect(() => handlers.get(CH.pathCheck)?.({}, { terminalId: 't' })).toThrow()
    expect(() =>
      handlers.get(CH.pathCheck)?.({}, { terminalId: 't', candidates: [], extra: 1 })
    ).toThrow()
    await expect(
      Promise.resolve().then(() => handlers.get(CH.pathOpen)?.({}, { terminalId: 't', text: '' }))
    ).rejects.toThrow()
    expect(deps.openPath).not.toHaveBeenCalled()
  })
})
