// `snapshotSeq` counts applied snapshots only: the list's pull reads it (phone-motion D2).
import { beforeEach, describe, expect, it } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import { useBoardStore } from './boardStore'

const card: RemoteSession = {
  id: 'a',
  sessionName: 'a',
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: 't-a'
}

describe('boardStore snapshotSeq', () => {
  beforeEach(() => useBoardStore.getState().clear())

  it('applySnapshot bumps it; applyDelta and clear do not', () => {
    const s = useBoardStore.getState()
    const start = useBoardStore.getState().snapshotSeq
    s.applySnapshot([card])
    expect(useBoardStore.getState().snapshotSeq).toBe(start + 1)
    s.applyDelta({ type: 'session.updated', ...card })
    s.applyDelta({ type: 'session.removed', id: 'a', sessionName: 'a', projectPath: '/p' })
    s.clear()
    expect(useBoardStore.getState().snapshotSeq).toBe(start + 1)
  })
})
