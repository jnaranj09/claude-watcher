import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('sessions.archive', () => {
  it('archives a terminal main knows and answers {}', async () => {
    const f = makeFakeContext({ knownTerminals: ['t1'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.archive', { body: { terminalId: 't1' } })
    expect(r).toMatchObject({ ok: true, output: {} })
    expect(f.serviceCalls).toEqual(['archive:t1'])
  })

  it('an unknown terminal is unknown_terminal and archives nothing', async () => {
    const f = makeFakeContext()
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.archive', { body: { terminalId: 'nope' } })
    expect(r).toMatchObject({ ok: false, status: 404, code: 'unknown_terminal' })
    expect(f.serviceCalls).toEqual([])
  })

  it('a blank terminal id is invalid_request with its path', async () => {
    rig = await startTestRemote({ context: makeFakeContext().ctx })
    const r = await rig.rpc('sessions.archive', { body: { terminalId: '' } })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request', path: 'terminalId' })
  })

  it('mirrors the desktop channel', async () => {
    const { remoteCommands } = await import('./index')
    expect(remoteCommands.find((c) => c.id === 'sessions.archive')?.mirrors).toEqual([
      'sessionArchive'
    ])
  })
})
