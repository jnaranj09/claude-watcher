// `chat.stop` over the real remote server: every Stop refusal reaches the phone as its own code,
// and a body with anything but a terminal id is `invalid_request` with no Stop.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import type { StopRefusal } from '../../send/stopTurn'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => {
  rig?.stop()
  rig = null
})

/** A new refusal does not compile until it is listed. */
const CODES: Record<StopRefusal, true> = {
  session_not_live: true,
  not_working: true,
  stop_recent: true,
  stop_menu_open: true
}

describe('chat.stop', () => {
  it('stops the terminal and answers stopped', async () => {
    const f = makeFakeContext({ phoneStopOutcome: { ok: true } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.stop', { body: { terminalId: 'term-1' } })
    expect(r).toMatchObject({ ok: true, output: { stopped: true } })
    expect(f.phoneChatCalls).toEqual(['stop:term-1'])
  })

  it.each(Object.keys(CODES) as StopRefusal[])(
    'a %s refusal is a 409 with that code',
    async (code) => {
      const f = makeFakeContext({ phoneStopOutcome: { ok: false, code } })
      rig = await startTestRemote({ context: f.ctx })
      const r = await rig.rpc('chat.stop', { body: { terminalId: 'term-1' } })
      expect(r).toMatchObject({ ok: false, status: 409, code })
    }
  )

  it.each([
    ['an extra key', { terminalId: 'term-1', text: 'x' }],
    ['no terminal id', {}],
    ['an empty terminal id', { terminalId: '' }]
  ])('%s is invalid_request and nothing is stopped', async (_name, body) => {
    const f = makeFakeContext({ phoneStopOutcome: { ok: true } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.stop', { body })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
    expect(f.phoneChatCalls).toEqual([])
  })
})
