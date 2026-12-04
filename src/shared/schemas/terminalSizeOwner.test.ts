// `terminal:size-owner` (main → renderer) is validated at source (spec 2026-11-25 §4).
import { describe, it, expect } from 'vitest'
import { TerminalSizeOwnerSchema } from './terminal'

describe('TerminalSizeOwnerSchema', () => {
  it('accepts a desktop or phone owner with its size', () => {
    for (const owner of ['desktop', 'phone']) {
      expect(
        TerminalSizeOwnerSchema.safeParse({ terminalId: 't', owner, cols: 40, rows: 20 }).success
      ).toBe(true)
    }
  })

  it('fails closed on an unknown owner, a blank id, an out-of-range size or an extra key', () => {
    const ok = { terminalId: 't', owner: 'phone', cols: 40, rows: 20 }
    for (const bad of [
      { ...ok, owner: 'tablet' },
      { ...ok, terminalId: '' },
      { ...ok, cols: 0 },
      { ...ok, rows: 1001 },
      { ...ok, extra: 1 }
    ]) {
      expect(TerminalSizeOwnerSchema.safeParse(bad).success).toBe(false)
    }
  })
})
