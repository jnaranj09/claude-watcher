// The Past list's filters (spec 2026-12-10 phone tags, "Filter state"): one `SessionFilters` per
// workspace id, in memory, kept while the app runs and never saved (the desktop's rule). Stored as
// picked: a reader goes through `effectiveFilters` with the shown workspace's visible tags, so a tag
// gone from the list drops out at read time; folders stay. The search is the screen's own box.
import { create } from 'zustand'
import { PAST_FILTER_TYPES } from '@shared/filters/pastFilters'
import { clearType, NO_FILTERS, type SessionFilters } from '@shared/filters/sessionFilters'

interface PastFiltersState {
  byWorkspace: Record<string, SessionFilters>
  get(ws: string): SessionFilters
  set(ws: string, f: SessionFilters): void
  /** `Clear all`: the four Past types off, in that workspace only. */
  clearAll(ws: string): void
}

export const usePastFiltersStore = create<PastFiltersState>((set, get) => ({
  byWorkspace: {},
  get: (ws) => get().byWorkspace[ws] ?? NO_FILTERS,
  set: (ws, f) => set((s) => ({ byWorkspace: { ...s.byWorkspace, [ws]: f } })),
  clearAll: (ws) =>
    set((s) => ({
      byWorkspace: {
        ...s.byWorkspace,
        [ws]: PAST_FILTER_TYPES.reduce(clearType, s.byWorkspace[ws] ?? NO_FILTERS)
      }
    }))
}))
