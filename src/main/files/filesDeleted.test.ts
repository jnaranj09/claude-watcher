// Deleted sessions' uploads go with them (spec 2026-11-27 file transfer): never throws.
import { describe, expect, it, vi } from 'vitest'
import { markSessionsDeletedInFiles } from './filesDeleted'

describe('markSessionsDeletedInFiles', () => {
  it('hands the ids to removeSessions', () => {
    const removeSessions = vi.fn()
    markSessionsDeletedInFiles(() => ({ removeSessions }), ['a', 'b'], vi.fn())
    expect(removeSessions).toHaveBeenCalledWith(['a', 'b'])
  })

  it('does nothing while the upload store is absent or no id is given', () => {
    const removeSessions = vi.fn()
    markSessionsDeletedInFiles(() => null, ['a'], vi.fn())
    markSessionsDeletedInFiles(() => ({ removeSessions }), [], vi.fn())
    expect(removeSessions).not.toHaveBeenCalled()
  })

  it('swallows a throw and logs a code only', () => {
    const log = vi.fn()
    const removeSessions = vi.fn(() => {
      throw new Error('/secret/path')
    })
    expect(() => markSessionsDeletedInFiles(() => ({ removeSessions }), ['a'], log)).not.toThrow()
    expect(log).toHaveBeenCalledWith('[claude-watcher][files] code=files_forget_failed')
  })
})
