// Past sessions — the renderer PROJECTION of main's history (state.md: main is truth; this is a
// hydrated copy replaced wholesale from every IPC result). Loaded when the dialog opens, and again
// on each `past-sessions:changed` push while the Past page is open (a phone edit shows).
import { createStore, type StoreApi } from 'zustand/vanilla'
import { useStore } from 'zustand'
import type { PastSession, PastSessionOpenResult } from '../../../shared/ipc/contract'
import { boardStore } from './boardStore'
import { setActiveWorkspace, workspacesStore } from './workspacesStore'

export interface PastSessionsState {
  sessions: PastSession[]
  loaded: boolean
  hydrate: (sessions: PastSession[]) => void
}
export type PastSessionsStoreApi = StoreApi<PastSessionsState>

export function createPastSessionsViewStore(): PastSessionsStoreApi {
  return createStore<PastSessionsState>((set) => ({
    sessions: [],
    loaded: false,
    hydrate: (sessions) => set({ sessions, loaded: true })
  }))
}

export const pastSessionsStore = createPastSessionsViewStore()

export function usePastSessions<T>(selector: (state: PastSessionsState) => T): T {
  return useStore(pastSessionsStore, selector)
}

export const selectPastSessions = (s: PastSessionsState): PastSession[] => s.sessions
export const selectPastSessionsLoaded = (s: PastSessionsState): boolean => s.loaded

const LOG_PREFIX = '[claude-watcher][past-sessions]'

/** Latest wins: every list read and every tag write takes the next number when it is SENT, and
 *  a list that lands after a newer one was sent is dropped (main answers invokes in order, so the
 *  newest sent is the freshest). */
let loadSeq = 0

/** Resolves `false` on a failed load (logged by code; the list already held is kept) so the dialog
 *  can say so in its load-error Callout — a swallowed failure left `loaded` false and the rail blank,
 *  indistinguishable from a load still in flight. An answer older than a newer read or tag write is
 *  dropped (latest wins); it still resolves `true`. Never rejects. */
export async function loadPastSessions(): Promise<boolean> {
  const seq = ++loadSeq
  try {
    const sessions = await window.pastSessions.list()
    if (seq === loadSeq) pastSessionsStore.getState().hydrate(sessions)
    return true
  } catch {
    console.warn(`${LOG_PREFIX} code=past_sessions_load_failed`)
    return false
  }
}

/** Whether the Past page is mounted: the page sets it in an effect. A push lists again only
 *  while it is on, so a closed page reads nothing. */
let pastSessionsPageOpen = false

export function setPastSessionsPageOpen(open: boolean): void {
  pastSessionsPageOpen = open
}

/** The renderer's ONE subscription to `past-sessions:changed`, made once by the app entry
 *  (`main.tsx`) for the window's life: while the Past page is open, each push lists again (a phone
 *  edit shows, I14). Returns the unsubscribe. */
export function subscribePastSessionsChanged(): () => void {
  return window.pastSessions.onChanged(() => {
    if (pastSessionsPageOpen) void loadPastSessions()
  })
}

/** Rethrows: the dialog maps the code to copy. */
export async function forgetPastSession(id: string): Promise<void> {
  pastSessionsStore.getState().hydrate(await window.pastSessions.forget(id))
}

/** Turn one tag on or off on a record (the Past sessions form's picker, through
 *  `setSessionTags`). Hydrates with the list main answers BEFORE it resolves, so the click's
 *  pending entry settles onto the new list, never onto a stale base; a list read sent before this
 *  write is then dropped when it lands, so a refused write lists again while the Past page is
 *  open. Resolves with that list. Rethrows: the caller (`setSessionTags`'s `onError`) maps
 *  the code to copy. */
export async function setPastSessionTag(
  id: string,
  tagId: string,
  on: boolean
): Promise<PastSession[]> {
  loadSeq++
  try {
    const sessions = await window.pastSessions.setTag(id, tagId, on)
    pastSessionsStore.getState().hydrate(sessions)
    return sessions
  } catch (err) {
    // The bump above dropped any list read still in flight (a push's, e.g. a phone edit), and a
    // refused write answers no list: read again so the open page does not keep stale rows. The
    // bump stays before the await: the push of the desktop's own write lands before the reply,
    // and the fresher read it starts must not be dropped.
    if (pastSessionsPageOpen) void loadPastSessions()
    throw err
  }
}

/** Open's tail, shared with Resume by id: the launch's workspace becomes the active one first,
 *  then the terminal opens exactly like the `+ New session` popover's. */
async function openResumed(result: PastSessionOpenResult): Promise<PastSessionOpenResult> {
  if (workspacesStore.getState().activeId !== result.workspaceId) {
    await setActiveWorkspace(result.workspaceId)
  }
  boardStore.getState().openLaunchedTerminal(result.terminalId, result.name, result.workspaceId)
  return result
}

/**
 * D-1 / D-12 — resume a record IN THE APP and take the view. Main registers the `--resume`
 * recipe and answers with the terminal to open; this opens it exactly like the `+ New session`
 * popover does (`openLaunchedTerminal`: registry + focus). The record's workspace becomes the
 * active one first, or the focused terminal would sit hidden under another workspace's board.
 * Rethrows the code (`not_found` / `folder_missing` / `already_open`) for the dialog's error toast
 * (every caller goes through `openOrFocusPast`, which tries `focusLiveSession` on `already_open`).
 */
export async function openPastSession(id: string): Promise<PastSessionOpenResult> {
  return openResumed(await window.pastSessions.open(id))
}

/**
 * Import (spec 2026-10-03 E) — a claude session the app did not launch, into the workspace the
 * operator CHOSE on the Import page (an id the app already knows resumes as its record, in that
 * record's workspace). `id` must already be trimmed and lower-cased by the caller. Rethrows the
 * code for the page's error toast.
 */
export async function resumeSessionById(
  id: string,
  workspaceId: string
): Promise<PastSessionOpenResult> {
  return openResumed(await window.pastSessions.resumeById(id, workspaceId))
}

/**
 * UX-10 (decided 2026-09-28: Resume REPLACES the dead pane) — resume the conversation a dead
 * terminal last ran. Main resolves the id from its own launch record (the renderer's binding died
 * with the card) and runs the same checks as Open; this opens the new terminal exactly like Open
 * does, THEN forgets the dead one, so dead panes never pile up. Rethrows the code for the pane's
 * own error line; a refusal leaves the dead pane as it was.
 */
export async function resumeDeadTerminal(terminalId: string): Promise<void> {
  const result = await window.pastSessions.resumeTerminal(terminalId)
  if (workspacesStore.getState().activeId !== result.workspaceId) {
    await setActiveWorkspace(result.workspaceId)
  }
  boardStore.getState().openLaunchedTerminal(result.terminalId, result.name, result.workspaceId)
  boardStore.getState().forgetLaunchedTerminal(terminalId)
}

/**
 * Spec Open step 3 — Open was refused `already_open`: the session is live on the board, so take
 * the operator to ITS card instead, exactly like a card click (`activateCard`: select, acknowledge,
 * show its own terminal in the focused view). The card's workspace (session truth, which may
 * differ from the record's: the card can have moved) becomes the active one first, or the terminal
 * would sit hidden under another workspace's board. Resolves `false` — and changes nothing — when
 * the renderer knows no card or no terminal for the id; the dialog then shows its error toast.
 * Never rejects.
 */
export async function focusLiveSession(id: string): Promise<boolean> {
  const board = boardStore.getState()
  const card = board.sessionsById[id]
  const terminalId = board.terminalIdBySessionId[id]
  if (card === undefined || terminalId === undefined) return false
  if (workspacesStore.getState().activeId !== card.workspaceId) {
    await setActiveWorkspace(card.workspaceId)
  }
  boardStore.getState().activateCard(id)
  // `true` means the operator is now looking at it (the card could have left during the await).
  const after = boardStore.getState()
  return after.viewMode === 'focused' && after.focusedTerminalId === terminalId
}
