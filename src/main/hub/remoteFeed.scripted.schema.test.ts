// Scripted sessions (ADR 0005, F18 Task 6, R4 reversed): the phone's own schema accepts what the
// real hub projects for a scripted card, `scripted: true` included.
import { afterEach, describe, expect, it } from 'vitest'
import { RemoteSessionSchema } from '../../shared/remote/protocol'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { disposeHub, ID, startHub } from './test/hubRig'

afterEach(disposeHub)

describe('a scripted card on the phone wire', () => {
  it('parses through RemoteSessionSchema with scripted: true', async () => {
    const { hub } = await startHub()
    hub.upsertLaunched(launchedSession(ID, { scripted: true }))
    const parsed = RemoteSessionSchema.safeParse(hub.remoteSessions()[0])
    expect(parsed.success).toBe(true)
    expect(parsed.data).toMatchObject({ id: ID, scripted: true })
  })
})
