import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('sessions.delete', () => {
  it('deletes a known terminal, with the session id as a hint', async () => {
    const f = makeFakeContext({ knownTerminals: ['t1'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.delete', { body: { terminalId: 't1', sessionId: 's1' } })
    expect(r).toMatchObject({ ok: true, output: {} })
    expect(f.serviceCalls).toEqual(['delete:t1,s1'])
  })

  it('a null session id is a valid hint (a dead pane has none)', async () => {
    const f = makeFakeContext({ knownTerminals: ['t1'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.delete', { body: { terminalId: 't1', sessionId: null } })
    expect(r.ok).toBe(true)
    expect(f.serviceCalls).toEqual(['delete:t1,null'])
  })

  it('an unknown terminal is unknown_terminal and deletes nothing', async () => {
    const f = makeFakeContext()
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.delete', { body: { terminalId: 'nope', sessionId: null } })
    expect(r).toMatchObject({ ok: false, status: 404, code: 'unknown_terminal' })
    expect(f.serviceCalls).toEqual([])
  })
})
