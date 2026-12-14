// The Past list changed on the desktop (`past.changed`, no payload): a screen that lists Past
// watches `changed` and lists again. `boardBinding.ts` bumps it.
import { create } from 'zustand'

interface PastState {
  changed: number
  bump(): void
}

export const usePastStore = create<PastState>((set) => ({
  changed: 0,
  bump: () => set((s) => ({ changed: s.changed + 1 }))
}))
