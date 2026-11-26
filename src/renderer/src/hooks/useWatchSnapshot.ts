// Reload recovery (spec 2026-11-25 §1): main sends the board and the live terminals on every load
// of the page. The ptys outlive a reload (main owns them), so the renderer replaces its board and
// registers the missing terminals (`boardStore.applyWatchSnapshot`). Focus is not touched. A
// snapshot main sent before this effect ran waits in the preload and arrives here once.
// `smoke` skips it (no hub in smoke mode). Guarded like `window.themes`: older App tests stub only
// the bridges they touch.
import { useEffect } from 'react'
import { boardStore } from '../stores/boardStore'

export function useWatchSnapshot(smoke: boolean): void {
  useEffect(() => {
    if (smoke) return
    if (typeof window.watch.onWatchSnapshot !== 'function') return
    return window.watch.onWatchSnapshot((snapshot) =>
      boardStore.getState().applyWatchSnapshot(snapshot)
    )
  }, [smoke])
}
