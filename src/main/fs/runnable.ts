// The app's ONE "would the system run this file instead of showing it" check. Two callers keep
// their own answer to a runnable file: Context's `Open in editor` refuses it, a terminal's
// Ctrl+click shows it in its folder. Never logs a path.
import { extname } from 'node:path'
import { stat } from 'node:fs/promises'

/** Types the system runs when opened, on any platform (Linux launchers, macOS, Windows). */
export const LAUNCHER_TYPES = new Set([
  '.desktop',
  '.appimage',
  '.app',
  '.command',
  '.jar',
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.com',
  '.scr',
  '.lnk',
  '.ps1',
  '.vbs'
])

/** Windows: the default handler runs an installer, a shortcut, a script host or an interpreter. */
const WIN32_TYPES = new Set([
  '.js',
  '.jse',
  '.vbe',
  '.wsf',
  '.wsh',
  '.ws',
  '.hta',
  '.reg',
  '.url',
  '.cpl',
  '.msc',
  '.msp',
  '.pif',
  '.scf',
  '.py',
  '.pyw',
  '.appref-ms',
  '.application',
  '.settingcontent-ms',
  '.psc1',
  '.diagcab'
])

/** macOS: types Finder runs or installs when opened. */
const DARWIN_TYPES = new Set([
  '.terminal',
  '.workflow',
  '.action',
  '.pkg',
  '.mpkg',
  '.dmg',
  '.scpt',
  '.fileloc',
  '.inetloc'
])

/** Linux runs a file only by its execute bit or as a launcher, so it has no list of its own. */
const PLATFORM_TYPES: Partial<Record<NodeJS.Platform, ReadonlySet<string>>> = {
  win32: WIN32_TYPES,
  darwin: DARWIN_TYPES
}

export async function isRunnable(
  path: string,
  platform: NodeJS.Platform = process.platform
): Promise<boolean> {
  const type = extname(path).toLowerCase()
  if (LAUNCHER_TYPES.has(type)) return true
  if (PLATFORM_TYPES[platform]?.has(type) === true) return true
  if (platform === 'win32') return false
  try {
    // `stat` follows a symlink: the target's mode is what the system would run.
    return ((await stat(path)).mode & 0o111) !== 0
  } catch {
    return true // unreadable: not known to be safe to hand to the system
  }
}
