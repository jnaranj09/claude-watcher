// Ctrl+click on a file path in a terminal (spec 2026-11-27 §3). The renderer sends only the text
// it saw and its terminal id; the folder to resolve against comes from main's own records
// (`deps.folderOf`), and existence is checked here, never trusted from the renderer.
// A runnable file is shown in its folder, never opened: the system would run it.
//
// `openPath` is NOT awaited: on Linux `shell.openPath`'s promise never settles (see
// `themes/openThemesFolder.ts`), so the answer goes out once the checks pass and a late failure
// is logged. Logs carry `code=` only: a path would leak the operator's folders.
import { statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

const LOG_PREFIX = '[claude-watcher][links]'
const LINE_COL = /:(\d+)(?::\d+)?$/

export interface FileOpenDeps {
  /** The terminal's folder: the session's `projectPath`, or a shell companion's `cwdFor`. */
  folderOf(terminalId: string): string | null
  home: string
  isFile(path: string): boolean // follows symlinks; false when missing
  isRunnable(path: string): Promise<boolean> // the shared check from src/main/fs/runnable.ts
  openPath(path: string): Promise<string> // Electron shell.openPath: '' on success
  showItemInFolder(path: string): void
  log(line: string): void
}

/** Where a terminal's relative paths resolve: a claude terminal's session folder (main's record,
 *  never the renderer's), else a shell companion's folder, else null. */
export function terminalFolder(
  lookups: {
    sessionIdForTerminal(terminalId: string): string | null
    projectPathOf(sessionId: string): string | null
    cwdFor(terminalId: string): string | null
  },
  terminalId: string
): string | null {
  const sessionId = lookups.sessionIdForTerminal(terminalId)
  const project = sessionId === null ? null : lookups.projectPathOf(sessionId)
  return project ?? lookups.cwdFor(terminalId)
}

/** An existing regular file; follows a symlink. False when missing or unreadable. */
export function isExistingFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** Strips `:line[:col]`, expands `~`, resolves against the folder. Null when a relative path has
 *  no folder. */
export function resolveCandidate(text: string, folder: string | null, home: string): string | null {
  const bare = text.replace(LINE_COL, '')
  if (bare === '~') return home
  if (bare.startsWith('~/')) return resolve(join(home, bare.slice(2)))
  if (isAbsolute(bare)) return resolve(bare)
  if (folder === null) return null
  return resolve(folder, bare)
}

/** Which candidates are existing regular files (indexes). */
export function existingFiles(
  deps: FileOpenDeps,
  terminalId: string,
  candidates: readonly string[]
): number[] {
  const folder = deps.folderOf(terminalId)
  const found: number[] = []
  candidates.forEach((text, index) => {
    const path = resolveCandidate(text, folder, deps.home)
    if (path !== null && deps.isFile(path)) found.push(index)
  })
  return found
}

export async function openFilePath(
  deps: FileOpenDeps,
  terminalId: string,
  text: string
): Promise<{ ok: true; how: 'opened' | 'shown' } | { ok: false; code: 'file_not_found' }> {
  const path = resolveCandidate(text, deps.folderOf(terminalId), deps.home)
  if (path === null || !deps.isFile(path)) return { ok: false, code: 'file_not_found' }
  if (await deps.isRunnable(path)) {
    deps.showItemInFolder(path)
    return { ok: true, how: 'shown' }
  }
  const failed = (): void => deps.log(`${LOG_PREFIX} code=file_open_failed`)
  try {
    deps.openPath(path).then((problem) => {
      if (problem !== '') failed()
    }, failed)
  } catch {
    failed()
  }
  return { ok: true, how: 'opened' }
}
