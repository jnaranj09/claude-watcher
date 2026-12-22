// Scripted sessions (ADR 0005, F18 Task 6, R4 reversed / R17): the board card carries `scripted`
// to the window and the phone. A scripted card's delta and remote projection hold
// `scripted: true`; a plain card's hold no key.
import { afterEach, describe, expect, it } from 'vitest'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { disposeHub, ID, startHub } from './test/hubRig'

afterEach(disposeHub)

describe('scripted on the board card', () => {
  it('a scripted card: its board delta and its remote projection carry scripted', async () => {
    const { hub } = await startHub()
    const seen: unknown[] = []
    hub.onBoardEvent((p) => void seen.push(p.event))
    hub.upsertLaunched(launchedSession(ID, { scripted: true }))
    expect(seen.at(-1)).toMatchObject({ type: 'session.updated', id: ID, scripted: true })
    expect(hub.remoteSessions()[0]).toMatchObject({ id: ID, scripted: true })
  })

  it('a plain card: neither the delta nor the remote projection has the key', async () => {
    const { hub } = await startHub()
    const seen: unknown[] = []
    hub.onBoardEvent((p) => void seen.push(p.event))
    hub.renameLaunched(ID, 'renamed')
    expect(seen.at(-1)).not.toHaveProperty('scripted')
    expect(hub.remoteSessions()[0]).not.toHaveProperty('scripted')
  })
})
