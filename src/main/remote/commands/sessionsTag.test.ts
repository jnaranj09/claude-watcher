// `sessions.tag` (spec 2026-12-10 phone tags) over the real remote server: the phone turns one tag
// on or off on a live card. The body is `{ id, tagId, on }` only (`TagToggleSchema`, `.strict()`):
// a whole set or an extra key is `invalid_request` and nothing is written (T-P14, I5).
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'
import type { TagWriteRefusal } from '../../tags/tagToggle'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const BODY = { id: 's1', tagId: 't1', on: true }

describe('sessions.tag', () => {
  it('writes one tag on the live card and answers its tags', async () => {
    const f = makeFakeContext({ liveTagOutcome: { ok: true, tagIds: ['t0', 't1'] } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.tag', { body: BODY })
    expect(r).toMatchObject({ ok: true, output: { tagIds: ['t0', 't1'] } })
    expect(f.tagCalls).toEqual(['live:s1,t1,true'])
  })

  it.each<[TagWriteRefusal, number]>([
    ['session_not_found', 404],
    ['tag_not_found', 409],
    ['tag_out_of_scope', 409]
  ])('a %s refusal answers %i with its code', async (code, status) => {
    const f = makeFakeContext({ liveTagOutcome: { ok: false, code } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.tag', { body: BODY })
    expect(r).toMatchObject({ ok: false, status, code })
  })

  it('a body with a whole tag set or an extra key is invalid_request and nothing is written', async () => {
    const f = makeFakeContext({ liveTagOutcome: { ok: true, tagIds: ['t1'] } })
    rig = await startTestRemote({ context: f.ctx })
    const bodies: unknown[] = [
      // a whole set
      { id: 's1', tagIds: ['t1'] },
      // a whole set beside the toggle
      { ...BODY, tagIds: ['t1'] },
      // an extra key
      { ...BODY, name: 'x' },
      // no on
      { id: 's1', tagId: 't1' }
    ]
    for (const body of bodies) {
      const r = await rig.rpc('sessions.tag', { body })
      expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
    }
    expect(f.tagCalls).toEqual([])
  })
})
