import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('sessions.rename', () => {
  it('renames a session on the board, with the name trimmed by the existing schema', async () => {
    const f = makeFakeContext({ knownSessions: ['s1'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.rename', { body: { id: 's1', name: '  new name ' } })
    expect(r).toMatchObject({ ok: true, output: {} })
    expect(f.serviceCalls).toEqual(['rename:s1,new name'])
  })

  it('an unknown session is session_not_found', async () => {
    const f = makeFakeContext()
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.rename', { body: { id: 'nope', name: 'x' } })
    expect(r).toMatchObject({ ok: false, status: 404, code: 'session_not_found' })
    expect(f.serviceCalls).toEqual([])
  })

  it('a blank name is invalid_request', async () => {
    rig = await startTestRemote({ context: makeFakeContext({ knownSessions: ['s1'] }).ctx })
    const r = await rig.rpc('sessions.rename', { body: { id: 's1', name: '   ' } })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request', path: 'name' })
  })
})
