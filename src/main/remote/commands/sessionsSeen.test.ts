import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('sessions.seen', () => {
  it('marks a session seen', async () => {
    const f = makeFakeContext({ knownSessions: ['s1'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.seen', { body: { id: 's1' } })
    expect(r).toMatchObject({ ok: true, output: {} })
    expect(f.serviceCalls).toEqual(['seen:s1'])
  })

  it('an unknown session is session_not_found', async () => {
    const f = makeFakeContext()
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.seen', { body: { id: 'nope' } })
    expect(r).toMatchObject({ ok: false, status: 404, code: 'session_not_found' })
    expect(f.serviceCalls).toEqual([])
  })
})
