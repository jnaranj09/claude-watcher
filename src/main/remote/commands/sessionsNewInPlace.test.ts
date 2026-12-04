import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('sessions.newInPlace', () => {
  it("respawns a dead terminal's recipe and answers the same terminal id", async () => {
    const f = makeFakeContext({ respawn: 'ok' })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.newInPlace', { body: { terminalId: 't1' } })
    expect(r).toMatchObject({ ok: true, output: { terminalId: 't1' } })
    expect(f.serviceCalls).toEqual(['respawn:t1'])
  })

  it('a terminal whose pty is alive is not_dead', async () => {
    rig = await startTestRemote({ context: makeFakeContext({ respawn: 'not_dead' }).ctx })
    const r = await rig.rpc('sessions.newInPlace', { body: { terminalId: 't1' } })
    expect(r).toMatchObject({ ok: false, status: 409, code: 'not_dead' })
  })

  it('a terminal with no launch recipe is unknown_terminal', async () => {
    rig = await startTestRemote({ context: makeFakeContext({ respawn: 'unknown_terminal' }).ctx })
    const r = await rig.rpc('sessions.newInPlace', { body: { terminalId: 'x' } })
    expect(r).toMatchObject({ ok: false, status: 404, code: 'unknown_terminal' })
  })

  it('a pty that did not start is internal', async () => {
    rig = await startTestRemote({ context: makeFakeContext({ respawn: 'spawn_failed' }).ctx })
    const r = await rig.rpc('sessions.newInPlace', { body: { terminalId: 't1' } })
    expect(r).toMatchObject({ ok: false, status: 500, code: 'internal' })
  })
})
