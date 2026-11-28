// The files this phone saved to Downloads, by offer id: their `content://` URI and the type they were
// saved as, so `Open` still works after the app restarts or is updated (owner report 2026-11-28).
// One JSON file in the app's own data folder: Android keeps it across updates and drops it on
// uninstall. Not `expo-secure-store`: nothing here is a secret. Read fail-closed: a missing or bad
// file is an empty record (a bad one logs `code=saved_files_corrupt`, never its text).
import './zodConfig'
import * as FileSystem from 'expo-file-system/legacy'
import { z } from 'zod'

const SavedSchema = z.record(
  z.string().regex(/^[0-9a-f]{32}$/),
  z.object({ contentUri: z.string().startsWith('content://'), mime: z.string().max(255) }).strict()
)
export type SavedRecord = z.infer<typeof SavedSchema>

/** Where the record lives; tests pass their own. */
export interface SavedDisk {
  /** The file's text, or null when there is none. */
  read: () => Promise<string | null>
  write: (text: string) => Promise<void>
}

export async function loadSaved(disk: SavedDisk): Promise<SavedRecord> {
  const text = await disk.read().catch(() => {
    console.warn('[files] code=saved_files_read_failed')
    return null
  })
  if (text === null) return {}
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined // not JSON: fails the schema below like a bad shape
  }
  const parsed = SavedSchema.safeParse(json)
  if (parsed.success) return parsed.data
  console.warn('[files] code=saved_files_corrupt')
  return {}
}

/** Writes the record; a failed write logs and keeps the app going (the rows stay in memory). */
export async function writeSaved(disk: SavedDisk, record: SavedRecord): Promise<void> {
  await disk.write(JSON.stringify(record)).catch(() => {
    console.warn('[files] code=saved_files_write_failed')
  })
}

/** The record's file in the app's data folder; null when the folder is unknown. */
export function savedDisk(): SavedDisk | null {
  const dir = FileSystem.documentDirectory
  if (dir === null) return null
  const uri = `${dir}saved-files.json`
  return {
    read: async () =>
      (await FileSystem.getInfoAsync(uri)).exists ? FileSystem.readAsStringAsync(uri) : null,
    write: (text) => FileSystem.writeAsStringAsync(uri, text)
  }
}
