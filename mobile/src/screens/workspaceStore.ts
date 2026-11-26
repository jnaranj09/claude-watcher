// The workspace list (`workspaces.list`) and which one the list shows: one at a time, like the
// desktop board (owner pick, session list C). View-state; main owns the workspaces. Until the
// operator picks one, the desktop's active workspace is shown.
import { create } from 'zustand'
import type { ApiWorkspace } from '@shared/schemas/api'

interface WorkspaceStore {
  workspaces: ApiWorkspace[]
  /** The operator's pick; null until then. */
  picked: string | null
  set(workspaces: ApiWorkspace[]): void
  pick(id: string): void
}

export const useWorkspaceStore = create<WorkspaceStore>((set) => ({
  workspaces: [],
  picked: null,
  set: (workspaces) => set({ workspaces }),
  pick: (id) => set({ picked: id })
}))

/** The workspace to show: the pick if it still exists, else the desktop's active one, else the first. */
export function shownWorkspace(
  workspaces: readonly ApiWorkspace[],
  picked: string | null
): ApiWorkspace | null {
  return (
    workspaces.find((w) => w.id === picked) ??
    workspaces.find((w) => w.active) ??
    workspaces[0] ??
    null
  )
}
