import { describe, expect, it, vi } from 'vitest'
import { gridFor, measureThenFit } from './terminal-grid.js'

describe('gridFor', () => {
  it('fits whole cells into the box', () => {
    expect(gridFor(360, 400, 7.5, 16)).toEqual({ cols: 48, rows: 25 })
  })

  it('stays inside the protocol bounds', () => {
    expect(gridFor(100, 100, 8, 16)).toEqual({ cols: 12, rows: 6 })
    expect(gridFor(100000, 100000, 1, 1)).toEqual({ cols: 1000, rows: 1000 })
  })

  it('has no grid while the cell size is unknown: never a made-up size', () => {
    expect(gridFor(360, 400, 0, 0)).toBeNull()
    expect(gridFor(360, 400, Number.NaN, 16)).toBeNull()
    expect(gridFor(360, 400, 8, undefined as unknown as number)).toBeNull()
  })

  it('has no grid for an empty box', () => {
    expect(gridFor(0, 400, 8, 16)).toBeNull()
    expect(gridFor(360, 0, 8, 16)).toBeNull()
  })
})

describe('measureThenFit', () => {
  function rig(measures: Array<{ cols: number; rows: number } | null>, maxFrames = 5) {
    const queue: Array<() => void> = []
    const onGrid = vi.fn()
    const onUnavailable = vi.fn()
    let i = 0
    measureThenFit({
      measure: () => measures[Math.min(i++, measures.length - 1)] ?? null,
      schedule: (fn: () => void) => queue.push(fn),
      onGrid,
      onUnavailable,
      maxFrames
    })
    const run = (): void => {
      while (queue.length > 0) queue.shift()?.()
    }
    return { onGrid, onUnavailable, run }
  }

  it('reports the grid once the cell size is measured, and posts nothing before', () => {
    const r = rig([null, null, { cols: 48, rows: 20 }])
    r.run()
    expect(r.onGrid.mock.calls).toEqual([[{ cols: 48, rows: 20 }]])
    expect(r.onUnavailable).not.toHaveBeenCalled()
  })

  it('gives up after a bounded number of frames with a clear failure, never a size', () => {
    const r = rig([null], 5)
    r.run()
    expect(r.onGrid).not.toHaveBeenCalled()
    expect(r.onUnavailable).toHaveBeenCalledTimes(1)
  })
})
