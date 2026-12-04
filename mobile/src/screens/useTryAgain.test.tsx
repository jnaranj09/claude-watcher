// `Try again` (device pass D4): it retries at once, and shows a short busy spinner, then stops.
import { useEffect } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TRY_AGAIN_BUSY_MS, useTryAgain } from './useTryAgain'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('useTryAgain', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('retries, is busy for a short while, then is not', async () => {
    const retry = vi.fn()
    let latest: { busy: boolean; tryAgain: () => void } | undefined
    function Probe(): null {
      const value = useTryAgain({ retry })
      useEffect(() => {
        latest = value
      })
      return null
    }
    await act(async () => {
      create(<Probe />)
    })
    expect(latest?.busy).toBe(false)
    await act(async () => latest?.tryAgain())
    expect(retry).toHaveBeenCalledTimes(1)
    expect(latest?.busy).toBe(true)
    await act(async () => {
      vi.advanceTimersByTime(TRY_AGAIN_BUSY_MS - 1)
    })
    expect(latest?.busy).toBe(true)
    await act(async () => {
      vi.advanceTimersByTime(2)
    })
    expect(latest?.busy).toBe(false)
  })
})
