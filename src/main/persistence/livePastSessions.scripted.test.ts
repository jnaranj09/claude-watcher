// Scripted sessions (ADR 0005, F18 Task 6): the live crash-recovery record carries `scripted`
// and `canSend`, so a crash then Resume keeps them; a change of `couldSend` alone is a change.
import { describe, expect, it } from 'vitest'
import type { PastSession } from '../../shared/schemas/pastSession'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { createLivePastSessions } from './livePastSessions'

const ID = 'sess-1'

function rig(): {
  writes: PastSession[]
  send: Set<string>
  live: ReturnType<typeof createLivePastSessions>
} {
  const writes: PastSession[] = []
  const send = new Set<string>()
  const live = createLivePastSessions({
    store: () => ({ markLive: (r) => writes.push(r), dropLive: () => undefined }),
    now: () => 1_000,
    couldMarkDone: () => false,
    couldSend: (id) => send.has(id)
  })
  return { writes, send, live }
}

describe('live record: scripted and canSend', () => {
  it('a scripted card that could send writes both literals', () => {
    const { writes, send, live } = rig()
    send.add(ID)
    live.onSession(launchedSession(ID, { scripted: true }))
    expect(writes.at(-1)).toMatchObject({ scripted: true, canSend: true })
  })

  it('a change of couldSend alone rewrites the record (the dedupe key holds it)', () => {
    const { writes, send, live } = rig()
    const card = launchedSession(ID, { scripted: true })
    live.onSession(card)
    expect(writes).toHaveLength(1)
    send.add(ID)
    live.onSession(card)
    expect(writes).toHaveLength(2)
    expect(writes.at(-1)).toMatchObject({ canSend: true })
  })

  it('a change of scripted alone rewrites the record', () => {
    const { writes, live } = rig()
    live.onSession(launchedSession(ID))
    live.onSession(launchedSession(ID, { scripted: true }))
    expect(writes).toHaveLength(2)
    expect(writes.at(-1)).toMatchObject({ scripted: true })
  })

  it('without the couldSend dep a record carries no canSend', () => {
    const writes: PastSession[] = []
    const live = createLivePastSessions({
      store: () => ({ markLive: (r) => writes.push(r), dropLive: () => undefined }),
      now: () => 1_000,
      couldMarkDone: () => false
    })
    live.onSession(launchedSession(ID, { scripted: true }))
    expect(writes.at(-1)).not.toHaveProperty('canSend')
  })
})
