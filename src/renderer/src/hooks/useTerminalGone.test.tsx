// The push reaches the board store through the hook (device pass D2).
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { boardStore } from '../stores/boardStore'
import { useTerminalGone } from './useTerminalGone'

let push: (e: { terminalId: string }) => void = () => {}
const off = vi.fn()

beforeEach(() => {
  off.mockClear()
  ;(window as unknown as { launch: unknown }).launch = {
    onTerminalGone: (cb: typeof push) => {
      push = cb
      return off
    }
  }
  boardStore.setState({
    focusedTerminalId: null,
    launchedTerminals: { t1: { terminalId: 't1', label: 'x', workspaceId: 'w', launchedAt: 1 } }
  } as never)
})

describe('useTerminalGone', () => {
  it('drops the terminal a pushed id names', () => {
    renderHook(() => useTerminalGone(false))
    push({ terminalId: 't1' })
    expect(boardStore.getState().launchedTerminals['t1']).toBeUndefined()
  })

  it('subscribes only outside SMOKE, and unsubscribes on unmount', () => {
    renderHook(() => useTerminalGone(true))
    expect(off).not.toHaveBeenCalled()
    const hook = renderHook(() => useTerminalGone(false))
    hook.unmount()
    expect(off).toHaveBeenCalledTimes(1)
  })

  it('a missing bridge is no push', () => {
    ;(window as unknown as { launch: unknown }).launch = {}
    expect(() => renderHook(() => useTerminalGone(false))).not.toThrow()
  })
})
