// The run's version reads gain a non-blocking read (F18 residual R-2): `readAsync` runs the async
// probe and keeps its answer as `last`, the value the launch gate and the send path read.
import { describe, expect, it } from 'vitest'
import { createVersionReads } from './claudeVersion'

describe('createVersionReads readAsync', () => {
  it('keeps the async probe’s answer as last, without running the blocking probe', async () => {
    let blocking = 0
    const reads = createVersionReads(
      () => {
        blocking += 1
        return '2.1.300 (Claude Code)'
      },
      () => Promise.resolve('2.2.0 (Claude Code)')
    )
    expect(await reads.readAsync()).toBe('2.2.0 (Claude Code)')
    expect(reads.last()).toBe('2.2.0 (Claude Code)')
    expect(blocking).toBe(0)
  })

  it('with no async probe, runs the blocking one after the call returns', async () => {
    let blocking = 0
    const reads = createVersionReads(() => {
      blocking += 1
      return null
    })
    const pending = reads.readAsync()
    expect(blocking).toBe(0)
    expect(await pending).toBeNull()
    expect(reads.last()).toBeNull()
  })
})
