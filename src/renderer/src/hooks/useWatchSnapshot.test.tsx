// Reload recovery: the hook hands each snapshot to the board store, and stops on unmount.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderComponent } from '../test/renderComponent'
import { useWatchSnapshot } from './useWatchSnapshot'
import { boardStore } from '../stores/boardStore'
import type { WatchSnapshotPayload } from '../../../shared/ipc/contract'

let push: ((snapshot: WatchSnapshotPayload) => void) | null
const off = vi.fn()

function Probe({ smoke }: { smoke: boolean }): null {
  useWatchSnapshot(smoke)
  return null
}

beforeEach(() => {
  push = null
  off.mockClear()
  ;(window as unknown as { watch: unknown }).watch = {
    onWatchSnapshot: (cb: (snapshot: WatchSnapshotPayload) => void) => {
      push = cb
      return off
    }
  }
})

describe('useWatchSnapshot', () => {
  it('applies each snapshot to the board store and unsubscribes on unmount', () => {
    const apply = vi.spyOn(boardStore.getState(), 'applyWatchSnapshot')
    const { unmount } = renderComponent(<Probe smoke={false} />)
    const snapshot = { sessions: [], terminals: [] }
    push?.(snapshot)
    expect(apply).toHaveBeenCalledWith(snapshot)
    unmount()
    expect(off).toHaveBeenCalledTimes(1)
  })

  it('subscribes to nothing in smoke mode', () => {
    const { unmount } = renderComponent(<Probe smoke />)
    expect(push).toBeNull()
    unmount()
  })
})
