// `chat.page` over the real remote server: a refusal table per code, and a body the schema refuses
// (an extra key, a `path` key) answers `invalid_request` with nothing read.
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatPage } from '../../../shared/remote/chat'
import type { ChatRefusal } from '../../chat/chatPage'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const ID = '11111111-1111-4111-8111-111111111111'
const LIVE = { kind: 'live', terminalId: 'term-1' }
const PAGE: ChatPage = { sessionId: ID, items: [], earlier: null, gap: false }

describe('chat.page', () => {
  it('answers the page and passes the target and cursor through', async () => {
    const f = makeFakeContext({ chatPageOutcome: { ok: true, body: PAGE } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.page', { body: { target: LIVE, before: 'v1.x' } })
    expect(r).toMatchObject({ ok: true, output: PAGE })
    expect(f.chatCalls).toEqual([`page:${JSON.stringify(LIVE)}|v1.x`])
  })

  it.each<[ChatRefusal['status'], ChatRefusal['code']]>([
    [400, 'invalid_request'],
    [404, 'session_not_found'],
    [409, 'transcript_missing'],
    [409, 'cursor_stale'],
    [500, 'internal']
  ])('a %i %s refusal reaches the phone as it is', async (status, code) => {
    const f = makeFakeContext({ chatPageOutcome: { ok: false, status, code } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.page', { body: { target: LIVE } })
    expect(r).toMatchObject({ ok: false, status, code })
  })

  it.each([
    ['an extra key', { target: LIVE, extra: 1 }],
    ['a path key', { target: LIVE, path: '/etc/passwd' }],
    ['a path inside the target', { target: { kind: 'live', terminalId: 't', path: '/x' } }],
    ['no target', {}],
    ['a past target that is no UUID', { target: { kind: 'past', id: '../x' } }]
  ])('%s is invalid_request and nothing is read', async (_name, body) => {
    const f = makeFakeContext({ chatPageOutcome: { ok: true, body: PAGE } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.page', { body })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
    expect(f.chatCalls).toEqual([])
  })
})
