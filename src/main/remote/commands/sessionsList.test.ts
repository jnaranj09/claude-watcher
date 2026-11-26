// `sessions.list` over the real remote server: the phone's session list, validated at source.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

const SESSION = {
  id: 's1',
  sessionName: 'billing',
  projectPath: '/work/api',
  status: 'NeedsPermission',
  column: 'needs-you' as const,
  enteredColumnAt: 5,
  pid: 7,
  workspaceId: 'default',
  tagIds: [],
  pendingToolDetail: 'rm -rf build',
  terminalId: 't1'
}

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('sessions.list', () => {
  it('answers the hub session list, content included', async () => {
    rig = await startTestRemote({ context: makeFakeContext({ remoteSessions: [SESSION] }).ctx })
    const r = await rig.rpc('sessions.list')
    expect(r).toMatchObject({ ok: true, output: [SESSION] })
  })

  it('refuses an input it does not take', async () => {
    rig = await startTestRemote({ context: makeFakeContext().ctx })
    const r = await rig.rpc('sessions.list', { query: { x: '1' } })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
  })
})
