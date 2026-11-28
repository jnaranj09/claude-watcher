import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  existingFiles,
  isExistingFile,
  openFilePath,
  resolveCandidate,
  terminalFolder,
  type FileOpenDeps
} from './filePaths'

function rig(over: Partial<FileOpenDeps> = {}): {
  deps: FileOpenDeps
  logs: string[]
  openPath: ReturnType<typeof vi.fn>
  showItemInFolder: ReturnType<typeof vi.fn>
} {
  const logs: string[] = []
  const openPath = vi.fn(async () => '')
  const showItemInFolder = vi.fn()
  const deps: FileOpenDeps = {
    folderOf: () => '/w',
    home: '/h',
    isFile: () => true,
    isRunnable: async () => false,
    openPath,
    showItemInFolder,
    log: (line) => logs.push(line),
    ...over
  }
  return { deps, logs, openPath, showItemInFolder }
}

describe('resolveCandidate', () => {
  it('strips :line:col and resolves against the folder', () => {
    expect(resolveCandidate('src/a.ts:42:7', '/w', '/h')).toBe('/w/src/a.ts')
    expect(resolveCandidate('src/a.ts:42', '/w', '/h')).toBe('/w/src/a.ts')
  })
  it('expands ~ without a folder', () => {
    expect(resolveCandidate('~/x.pdf', null, '/h')).toBe('/h/x.pdf')
  })
  it('keeps an absolute path', () => {
    expect(resolveCandidate('/etc/a.txt', null, '/h')).toBe('/etc/a.txt')
  })
  it('is null for a relative path with no folder', () => {
    expect(resolveCandidate('a.ts', null, '/h')).toBeNull()
  })
})

describe('existingFiles', () => {
  it('returns the indexes of existing files, resolved per terminal folder', () => {
    const seen: string[] = []
    const { deps } = rig({
      folderOf: (id) => (id === 't1' ? '/w' : null),
      isFile: (p) => {
        seen.push(p)
        return p.endsWith('ok.ts')
      }
    })
    expect(existingFiles(deps, 't1', ['ok.ts', 'no.ts:3', '~/ok.ts'])).toEqual([0, 2])
    expect(existingFiles(deps, 'gone', ['ok.ts'])).toEqual([])
  })
})

describe('openFilePath', () => {
  it.each(['a 0o755 file', 'a .jar', 'a .desktop', 'an unreadable file'])(
    'shows %s in its folder and never opens it',
    async () => {
      const r = rig({ isRunnable: async () => true })
      expect(await openFilePath(r.deps, 't', 'x')).toEqual({ ok: true, how: 'shown' })
      expect(r.showItemInFolder).toHaveBeenCalledWith('/w/x')
      expect(r.openPath).not.toHaveBeenCalled()
    }
  )

  it('opens a PDF with the OS default app', async () => {
    const r = rig()
    expect(await openFilePath(r.deps, 't', 'a.pdf:2')).toEqual({ ok: true, how: 'opened' })
    expect(r.openPath).toHaveBeenCalledWith('/w/a.pdf')
    expect(r.showItemInFolder).not.toHaveBeenCalled()
  })

  it('answers file_not_found when it is not a file, or has no folder', async () => {
    const r = rig({ isFile: () => false })
    expect(await openFilePath(r.deps, 't', 'a.pdf')).toEqual({ ok: false, code: 'file_not_found' })
    const n = rig({ folderOf: () => null })
    expect(await openFilePath(n.deps, 't', 'a.pdf')).toEqual({ ok: false, code: 'file_not_found' })
    expect(r.openPath).not.toHaveBeenCalled()
  })

  it('still answers opened when openPath never settles', async () => {
    const r = rig({ openPath: () => new Promise<string>(() => {}) })
    expect(await openFilePath(r.deps, 't', 'a.pdf')).toEqual({ ok: true, how: 'opened' })
  })

  it('logs file_open_failed late when openPath resolves a problem', async () => {
    const r = rig({ openPath: async () => 'failed to open /w/secret.pdf' })
    expect(await openFilePath(r.deps, 't', 'secret.pdf')).toEqual({ ok: true, how: 'opened' })
    await Promise.resolve()
    await Promise.resolve()
    expect(r.logs).toEqual(['[claude-watcher][links] code=file_open_failed'])
  })

  it('logs file_open_failed when openPath rejects', async () => {
    const r = rig({ openPath: () => Promise.reject(new Error('/w/secret.pdf')) })
    await openFilePath(r.deps, 't', 'secret.pdf')
    await Promise.resolve()
    await Promise.resolve()
    expect(r.logs).toEqual(['[claude-watcher][links] code=file_open_failed'])
  })

  it('logs file_open_failed when openPath throws synchronously, and still answers opened', async () => {
    const r = rig({
      openPath: () => {
        throw new Error('/w/secret.pdf')
      }
    })
    expect(await openFilePath(r.deps, 't', 'secret.pdf')).toEqual({ ok: true, how: 'opened' })
    expect(r.logs).toEqual(['[claude-watcher][links] code=file_open_failed'])
  })

  it('resolves against a shell terminal folder', async () => {
    const r = rig({ folderOf: (id) => (id === 'shell' ? '/shell/cwd' : null) })
    await openFilePath(r.deps, 'shell', 'n.pdf')
    expect(r.openPath).toHaveBeenCalledWith('/shell/cwd/n.pdf')
  })

  it('never logs a path', async () => {
    const r = rig({
      isFile: () => false
    })
    await openFilePath(r.deps, 't', '/secret/dir/f.pdf')
    const f = rig({ openPath: async () => 'bad /secret/f.pdf' })
    await openFilePath(f.deps, 't', '/secret/f.pdf')
    await Promise.resolve()
    await Promise.resolve()
    for (const line of [...r.logs, ...f.logs]) {
      expect(line).toMatch(/^\[claude-watcher\]\[links\] code=[a-z_]+$/)
    }
    expect(f.logs.length).toBeGreaterThan(0)
  })
})

describe('terminalFolder', () => {
  const lookups = {
    sessionIdForTerminal: (t: string): string | null => (t === 'claude' ? 's1' : null),
    projectPathOf: (s: string): string | null => (s === 's1' ? '/proj' : null),
    cwdFor: (t: string): string | null => (t === 'shell' ? '/shell-cwd' : null)
  }
  it("is the session's project folder for a claude terminal", () => {
    expect(terminalFolder(lookups, 'claude')).toBe('/proj')
  })
  it("is the shell companion's folder for a shell terminal", () => {
    expect(terminalFolder(lookups, 'shell')).toBe('/shell-cwd')
  })
  it('is null for a terminal nobody knows', () => {
    expect(terminalFolder(lookups, 'nope')).toBeNull()
  })
  it('falls back to the shell folder when the session has no record', () => {
    expect(
      terminalFolder({ ...lookups, projectPathOf: () => null, cwdFor: () => '/c' }, 'claude')
    ).toBe('/c')
  })
})

describe('isExistingFile', () => {
  it('is true for a file and a symlink to one, false for a folder and a missing path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'file-paths-'))
    try {
      const file = join(dir, 'a.txt')
      writeFileSync(file, 'x')
      symlinkSync(file, join(dir, 'link'))
      expect(isExistingFile(file)).toBe(true)
      expect(isExistingFile(join(dir, 'link'))).toBe(true)
      expect(isExistingFile(dir)).toBe(false)
      expect(isExistingFile(join(dir, 'missing'))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
