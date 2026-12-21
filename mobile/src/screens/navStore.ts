// Where the phone is: the session list, one session's terminal, the Past sessions screen, one Past
// session read as a chat, or the share screen with the files another app shared (mockup E). View-state only.
// `claudewatcher://terminal/<terminalId>` (what an alert's tap opens) goes to the terminal.
// Each terminal keeps its Chat or Terminal mode for the app's life (not saved; spec 2026-12-16
// "Phone" Mode, D26): opening it again, from the list or an alert, shows the kept mode.
import { create } from 'zustand'
import type { ChatMode } from '../chat/chatStore'
import type { SharedFile } from '../connection/filesNative'

export type Route =
  | { name: 'list' }
  | { name: 'terminal'; terminalId: string }
  | { name: 'past' }
  | { name: 'pastChat'; id: string; title: string; endedAt: number }
  | { name: 'share'; files: SharedFile[] }

/** A terminal never switched shows its terminal (the default until F18). */
const DEFAULT_MODE: ChatMode = 'terminal'

interface NavStore {
  route: Route
  /** The mode each terminal was last switched to; a terminal not here is in `DEFAULT_MODE`. */
  modes: Record<string, ChatMode>
  /** Idempotent: setting the mode a terminal already has changes nothing. */
  setMode(terminalId: string, mode: ChatMode): void
  modeFor(terminalId: string): ChatMode
  open(terminalId: string): void
  /** The Past sessions screen; `back()` returns to the list. */
  past(): void
  /** One Past session read in the Chat view; `past()` returns to the list. */
  pastChat(id: string, title: string, endedAt: number): void
  back(): void
  /** Shows the share screen; a share that arrives while it shows adds its files. */
  share(files: SharedFile[]): void
}

export const useNavStore = create<NavStore>((set, get) => ({
  route: { name: 'list' },
  modes: {},
  setMode: (terminalId, mode) =>
    set((s) =>
      (s.modes[terminalId] ?? DEFAULT_MODE) === mode
        ? s
        : { modes: { ...s.modes, [terminalId]: mode } }
    ),
  modeFor: (terminalId) => get().modes[terminalId] ?? DEFAULT_MODE,
  open: (terminalId) => set({ route: { name: 'terminal', terminalId } }),
  past: () => set({ route: { name: 'past' } }),
  pastChat: (id, title, endedAt) => set({ route: { name: 'pastChat', id, title, endedAt } }),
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
