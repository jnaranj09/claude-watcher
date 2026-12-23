// The last `chat.activity` of the viewed terminal: fresh for 5 s, gone with the connection.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainFrame } from '@shared/remote/protocol'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindActivity, useActivity, useActivityStore } from './activityStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let listeners: Set<(f: MainFrame) => void>
let unbind: () => void
let tree: ReactTestRenderer | undefined
/** What the hook returned on each render, newest last. */
const renders: ReturnType<typeof useActivity>[] = []
const seen = (): ReturnType<typeof useActivity> | undefined => renders.at(-1)

function Probe(): null {
  renders.push(useActivity('t1'))
  return null
}

function frame(quietMs: number | null, terminalId = 't1'): void {
  act(() => listeners.forEach((l) => l({ type: 'chat.activity', terminalId, quietMs })))
}
function wait(ms: number): void {
  act(() => void vi.advanceTimersByTime(ms))
}
function mount(): void {
  act(() => {
    tree = create(<Probe />)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  listeners = new Set()
  useActivityStore.setState({ last: null })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  unbind = bindActivity({
    onFrame: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    }
  })
})

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  unbind()
  vi.useRealTimers()
})

describe('useActivity', () => {
  it('is nothing before a frame', () => {
    mount()
    expect(seen()).toEqual({ quietMs: null, fresh: false })
  })

  it('is fresh for 5 s, then stale', () => {
    mount()
    frame(0)
    wait(4999)
    expect(seen()).toEqual({ quietMs: 0, fresh: true })
    wait(1)
    expect(seen()).toEqual({ quietMs: null, fresh: false })
  })

  it('a later frame is fresh again', () => {
    mount()
    frame(0)
    wait(6000)
    frame(null)
    expect(seen()).toEqual({ quietMs: null, fresh: true })
  })

  it('a screen that mounts on an old frame does not count it', () => {
    frame(0)
    wait(6000)
    mount()
    expect(seen()?.fresh).toBe(false)
  })

  it('another terminal does not count', () => {
    mount()
    frame(0, 't2')
    expect(seen()?.fresh).toBe(false)
  })

  it('a lost connection clears it, also after the reconnect', () => {
    mount()
    frame(0)
    act(() => useConnectionStore.setState({ state: 'connecting' }))
    expect(useActivityStore.getState().last).toBeNull()
    act(() => useConnectionStore.setState({ state: 'connected' }))
    expect(seen()?.fresh).toBe(false)
  })
})
