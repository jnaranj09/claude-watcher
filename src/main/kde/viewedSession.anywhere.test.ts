// `isViewedAnywhere` (spec 2026-11-25 §1 "Viewers"): the desktop rule, or the phone's terminal is
// this session's. `isViewingSession` itself is pinned by viewedSession.test.ts.
import { describe, it, expect } from 'vitest'
import { isViewedAnywhere, type ViewedAnywhereDeps } from './viewedSession'

const bound: Record<string, string> = { 'term-a': 'session-a', 'term-b': 'session-b' }

function deps(over: Partial<ViewedAnywhereDeps> = {}): ViewedAnywhereDeps {
  return {
    windowFocused: () => false,
    focusedTerminalId: () => null,
    sessionIdFor: (terminalId) => bound[terminalId] ?? null,
    remoteTerminalId: () => null,
    ...over
  }
}

describe('isViewedAnywhere', () => {
  it('is true when the desktop shows the session (the desktop rule)', () => {
    const d = deps({ windowFocused: () => true, focusedTerminalId: () => 'term-a' })
    expect(isViewedAnywhere('session-a', d)).toBe(true)
  })

  it("is true when the phone shows the session's terminal, desktop unfocused", () => {
    expect(isViewedAnywhere('session-b', deps({ remoteTerminalId: () => 'term-b' }))).toBe(true)
  })

  it('is false when the phone shows another session', () => {
    expect(isViewedAnywhere('session-a', deps({ remoteTerminalId: () => 'term-b' }))).toBe(false)
  })

  it('is false when nobody shows it', () => {
    expect(isViewedAnywhere('session-a', deps())).toBe(false)
  })

  it('is false for a phone terminal bound to no session', () => {
    expect(isViewedAnywhere('session-a', deps({ remoteTerminalId: () => 'term-x' }))).toBe(false)
  })
})
