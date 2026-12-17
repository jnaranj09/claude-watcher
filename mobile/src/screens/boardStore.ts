// The phone's copy of the board: `state.snapshot` replaces it, `state.delta` edits it. View-state
// only: main owns session truth, and the phone never invents or changes a card. It is emptied when
// a socket starts connecting, so a stale list is never shown as live (spec CUJ 6).
// `snapshotSeq` counts the snapshots applied (never deltas, never `clear`): the session list's pull
// reads it to end a failed refresh when a snapshot lands.
// `staggerShown` (view-state) is set once the session list first shows cards (`markStaggerShown`)
// and reset by `clear()`: the list staggers its cards in on that first show only (phone-motion D4).
import { create } from 'zustand'
import type { RemoteDelta, RemoteSession } from '@shared/remote/protocol'
import type { ColumnKey } from './sessionModel'

interface BoardStore {
  sessions: Record<string, RemoteSession>
  snapshotSeq: number
  staggerShown: boolean
  markStaggerShown(): void
  applySnapshot(sessions: readonly RemoteSession[]): void
  applyDelta(delta: RemoteDelta): void
  clear(): void
}

export const useBoardStore = create<BoardStore>((set) => ({
  sessions: {},
  snapshotSeq: 0,
  staggerShown: false,
  markStaggerShown: () => set({ staggerShown: true }),
  applySnapshot: (sessions) =>
    set((state) => ({
      sessions: Object.fromEntries(sessions.map((s) => [s.id, s])),
      snapshotSeq: state.snapshotSeq + 1
    })),
  applyDelta: (delta) =>
    set((state) => {
      if (delta.type === 'session.removed') {
        const rest = { ...state.sessions }
        delete rest[delta.id]
        return { sessions: rest }
      }
      const { type, ...session } = delta
      void type // the delta's tag is not part of the card
      return { sessions: { ...state.sessions, [session.id]: session } }
    }),
  clear: () => set({ sessions: {}, staggerShown: false })
}))

/** One column of one workspace, newest arrival first. */
export function selectColumn(
  sessions: Record<string, RemoteSession>,
  column: ColumnKey,
  workspaceId: string | null
): RemoteSession[] {
  return Object.values(sessions)
    .filter((s) => s.column === column && (workspaceId === null || s.workspaceId === workspaceId))
    .sort((a, b) => b.enteredColumnAt - a.enteredColumnAt)
}

export function selectByTerminal(
  sessions: Record<string, RemoteSession>,
  terminalId: string
): RemoteSession | undefined {
  return Object.values(sessions).find((s) => s.terminalId === terminalId)
}

/** The LAST card in board order with this terminal: during a `/clear` the old and the new session
 *  share the terminal for a moment, and the new one came last (spec 2026-12-16 "Phone" Status row). */
export function selectLastByTerminal(
  sessions: Record<string, RemoteSession>,
  terminalId: string
): RemoteSession | undefined {
  return Object.values(sessions).findLast((s) => s.terminalId === terminalId)
}
