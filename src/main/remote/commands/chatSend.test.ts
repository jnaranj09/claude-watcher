// `chat.send` over the real remote server: every refusal of the phone's door reaches the phone as
// its own code (not `internal`), and a body the schema refuses (an extra key, a text rule) is
// `invalid_request` with nothing sent.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import type { PhoneSendResult } from '../../send/sendWiring'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => {
  rig?.stop()
  rig = null
})

type Code = Exclude<Extract<PhoneSendResult, { ok: false }>['code'], 'session_not_scripted'>

/** Every code but `session_not_scripted`, which the phone's door cannot answer. A new refusal does
 *  not compile until it is listed. */
const CODES: Record<Code, true> = {
  session_not_live: true,
  claude_untested: true,
  input_not_ready: true,
  input_has_draft: true,
  input_recent: true,
  send_in_progress: true,
  send_not_confirmed: true,
  send_left_in_box: true,
  input_no_room: true
}

const BODY = { terminalId: 'term-1', text: 'claim 3' }

describe('chat.send', () => {
  it('sends the text to the terminal and answers sent', async () => {
    const f = makeFakeContext({ phoneSendOutcome: { ok: true } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.send', { body: BODY })
    expect(r).toMatchObject({ ok: true, output: { sent: true } })
    expect(f.phoneChatCalls).toEqual(['send:term-1|claim 3'])
  })

  it.each(Object.keys(CODES) as Code[])('a %s refusal is a 409 with that code', async (code) => {
    const f = makeFakeContext({ phoneSendOutcome: { ok: false, code } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.send', { body: BODY })
    expect(r).toMatchObject({ ok: false, status: 409, code })
  })

  it.each([
    ['an extra key', { ...BODY, extra: 1 }],
    ['no terminal id', { text: 'hi' }],
    ['an empty terminal id', { ...BODY, terminalId: '' }],
    ['no text', { terminalId: 'term-1' }],
    ['an empty text', { ...BODY, text: '' }],
    ['a blank text', { ...BODY, text: '   ' }],
    ['a text over 500 characters', { ...BODY, text: 'x'.repeat(501) }],
    ['a two-line text', { ...BODY, text: 'a\nb' }],
    ['a shell text', { ...BODY, text: '!ls' }],
    ['a bare slash command', { ...BODY, text: '/clear' }]
  ])('%s is invalid_request and nothing is sent', async (_name, body) => {
    const f = makeFakeContext({ phoneSendOutcome: { ok: true } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.send', { body })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
    expect(f.phoneChatCalls).toEqual([])
  })
})
