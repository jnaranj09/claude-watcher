// Where the phone is: the session list, one session's terminal, the Past sessions screen, or the
// share screen with the files another app shared (mockup E). View-state only.
// `claudewatcher://terminal/<terminalId>` (what an alert's tap opens) goes to the terminal.
import { create } from 'zustand'
import type { SharedFile } from '../connection/filesNative'

export type Route =
  | { name: 'list' }
  | { name: 'terminal'; terminalId: string }
  | { name: 'past' }
  | { name: 'share'; files: SharedFile[] }

interface NavStore {
  route: Route
  open(terminalId: string): void
  /** The Past sessions screen; `back()` returns to the list. */
  past(): void
  back(): void
  /** Shows the share screen; a share that arrives while it shows adds its files. */
  share(files: SharedFile[]): void
}

export const useNavStore = create<NavStore>((set) => ({
  route: { name: 'list' },
  open: (terminalId) => set({ route: { name: 'terminal', terminalId } }),
  past: () => set({ route: { name: 'past' } }),
  back: () => set({ route: { name: 'list' } }),
  share: (files) =>
    set((s) => {
      const shown = s.route.name === 'share' ? s.route.files : []
      const added = files.filter((f) => !shown.some((g) => g.uri === f.uri))
      return { route: { name: 'share', files: [...shown, ...added] } }
    })
}))

const LINK = /^claudewatcher:\/\/terminal\/([^/?#]+)\/?$/

/** The terminal id in an alert's deep link, or null for any other URL. */
export function parseTerminalLink(url: string): string | null {
  const id = LINK.exec(url)?.[1]
  if (id === undefined) return null
  try {
    const decoded = decodeURIComponent(id)
    return decoded.length > 0 && decoded.length <= 200 ? decoded : null
  } catch {
    return null
  }
}
