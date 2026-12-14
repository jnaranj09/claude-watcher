import { CH } from '../../shared/ipc/contract'
import { PastSessionsChangedSchema } from '../../shared/schemas/pastSession'

// The one `past-sessions:changed` payload: empty, parsed once by its schema (main→renderer,
// validated at source; zod-boundaries.md). It carries no record (names and folders are operator
// text): the renderer lists again through `past-sessions:list`.
const PAYLOAD = PastSessionsChangedSchema.parse({})

// Tell a window that the listed Past sessions changed (any write, whoever made it).
export function sendPastSessionsChanged(wc: Electron.WebContents): void {
  if (!wc.isDestroyed()) wc.send(CH.pastSessionsChanged, PAYLOAD)
}
