// Where the phone is: the session list, or one session's terminal. View-state only. `claudewatcher://
// terminal/<terminalId>` (what an alert's tap opens) goes to the terminal.
import { create } from 'zustand'

export type Route = { name: 'list' } | { name: 'terminal'; terminalId: string }

interface NavStore {
  route: Route
  open(terminalId: string): void
  back(): void
}

export const useNavStore = create<NavStore>((set) => ({
  route: { name: 'list' },
  open: (terminalId) => set({ route: { name: 'terminal', terminalId } }),
  back: () => set({ route: { name: 'list' } })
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
