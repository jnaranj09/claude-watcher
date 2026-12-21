// `chat.item` over the real remote server: a refusal table per code (413 `too_large` included), and
// a body the schema refuses (an extra key, a `path` key) answers `invalid_request` with nothing read.
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatRefusal } from '../../chat/chatPage'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const LIVE = { kind: 'live', terminalId: 'term-1' }
const ITEM_ID = '12:11111111-1111-4111-8111-111111111111'

describe('chat.item', () => {
  it('answers the text and passes the target and item id through', async () => {
    const f = makeFakeContext({ chatItemOutcome: { ok: true, body: { text: 'hello' } } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.item', { body: { target: LIVE, itemId: ITEM_ID } })
    expect(r).toMatchObject({ ok: true, output: { text: 'hello' } })
    expect(f.chatCalls).toEqual([`item:${JSON.stringify(LIVE)}|${ITEM_ID}`])
  })

  it.each<[ChatRefusal['status'], ChatRefusal['code']]>([
    [400, 'invalid_request'],
    [404, 'session_not_found'],
    [409, 'transcript_missing'],
    [409, 'item_stale'],
    [413, 'too_large'],
    [500, 'internal']
  ])('a %i %s refusal reaches the phone as it is', async (status, code) => {
    const f = makeFakeContext({ chatItemOutcome: { ok: false, status, code } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.item', { body: { target: LIVE, itemId: ITEM_ID } })
    expect(r).toMatchObject({ ok: false, status, code })
  })

  it.each([
    ['an extra key', { target: LIVE, itemId: ITEM_ID, extra: 1 }],
    ['a path key', { target: LIVE, itemId: ITEM_ID, path: '/etc/passwd' }],
    ['no item id', { target: LIVE }],
    ['an item id over 80 characters', { target: LIVE, itemId: 'x'.repeat(81) }]
  ])('%s is invalid_request and nothing is read', async (_name, body) => {
    const f = makeFakeContext({ chatItemOutcome: { ok: true, body: { text: 't' } } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('chat.item', { body })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
    expect(f.chatCalls).toEqual([])
  })
})
