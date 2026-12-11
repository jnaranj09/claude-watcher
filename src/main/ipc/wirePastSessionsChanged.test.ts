// Invariant I14 of phone tags (spec 2026-12-10 "Invariants"), the main half: a phone edit shows on
// an open desktop Past page because the REAL Past store's change reaches the desktop sender
// exactly once, and the returned unsubscribe stops it. LOCKED (`docs/agent/invariants.lock`): a
// builder never edits this file; changing an invariant is the owner's act.
import { describe, expect, it, vi } from 'vitest'
import { createPastSessionsStore } from '../persistence/pastSessions'
import type { PastSession } from '../../shared/schemas/pastSession'
import { wirePastSessionsChanged } from './wirePastSessionsChanged'

const RECORD: PastSession = {
  id: 'p1',
  name: 'billing api',
  cwd: '/home/op/work/api',
  workspaceId: 'default',
  tagIds: [],
  launchedAt: 100,
  endedAt: 200
}

describe('wirePastSessionsChanged (I14)', () => {
  it('a tag write on a listed record sends exactly once; after unsubscribe, nothing more', () => {
    const store = createPastSessionsStore({ log: () => undefined })
    store.archive(RECORD)
    const send = vi.fn()
    const off = wirePastSessionsChanged(store, send)
    store.setTags('p1', ['t'])
    expect(send).toHaveBeenCalledTimes(1)
    off()
    store.setTags('p1', ['t', 'u'])
    expect(send).toHaveBeenCalledTimes(1)
  })
})
