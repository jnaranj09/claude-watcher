// `past.tag` (spec 2026-12-10 phone tags) over the real remote server: the phone turns one tag on or
// off on an ended record. The body is `{ id, tagId, on }` only (`TagToggleSchema`, `.strict()`): a
// whole set or an extra key is `invalid_request` and nothing is written (T-P14, I5). A disk that
// refuses the write is 500 `store_write_failed` (I6).
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'
import type { TagWriteRefusal } from '../../tags/tagToggle'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const BODY = { id: 'r1', tagId: 't1', on: false }

describe('past.tag', () => {
  it('writes one tag on the record and answers its tags', async () => {
    const f = makeFakeContext({ pastTagOutcome: { ok: true, tagIds: ['t0'] } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.tag', { body: BODY })
    expect(r).toMatchObject({ ok: true, output: { tagIds: ['t0'] } })
    expect(f.tagCalls).toEqual(['past:r1,t1,false'])
  })

  it.each<[TagWriteRefusal, number]>([
    ['session_not_found', 404],
    ['already_open', 409],
    ['tag_not_found', 409],
    ['tag_out_of_scope', 409],
    ['store_write_failed', 500]
  ])('a %s refusal answers %i with its code', async (code, status) => {
    const f = makeFakeContext({ pastTagOutcome: { ok: false, code } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.tag', { body: BODY })
    expect(r).toMatchObject({ ok: false, status, code })
  })

  it('a body with a whole tag set or an extra key is invalid_request and nothing is written', async () => {
    const f = makeFakeContext({ pastTagOutcome: { ok: true, tagIds: [] } })
    rig = await startTestRemote({ context: f.ctx })
    const bodies: unknown[] = [
      // a whole set
      { id: 'r1', tagIds: ['t1'] },
      // a whole set beside the toggle
      { ...BODY, tagIds: ['t1'] },
      // an extra key
      { ...BODY, workspaceId: 'w1' },
      // an empty tag id
      { ...BODY, tagId: '' }
    ]
    for (const body of bodies) {
      const r = await rig.rpc('past.tag', { body })
      expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
    }
    expect(f.tagCalls).toEqual([])
  })
})
