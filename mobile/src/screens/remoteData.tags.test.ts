import { describe, expect, it, vi } from 'vitest'
import { RpcError } from '../connection/rpc'
import { BadAnswerError, tagLiveSession, tagPastSession } from './remoteData'

const req = { id: 's1', tagId: 't1', on: true }

describe('tagLiveSession / tagPastSession', () => {
  it.each([
    ['sessions.tag', tagLiveSession],
    ['past.tag', tagPastSession]
  ] as const)('%s sends the toggle as the body and resolves the tagIds', async (command, fn) => {
    const request = vi.fn().mockResolvedValue({ tagIds: ['t1'] })
    await expect(fn({ request }, req)).resolves.toEqual(['t1'])
    expect(request).toHaveBeenCalledWith(command, { body: req })
  })

  it('a refusal rejects with the RpcError and its code', async () => {
    const request = vi.fn().mockRejectedValue(new RpcError('tag_out_of_scope', 400))
    await expect(tagLiveSession({ request }, req)).rejects.toMatchObject({
      code: 'tag_out_of_scope'
    })
  })

  it('an answer that is not { tagIds } is a BadAnswerError', async () => {
    const request = vi.fn().mockResolvedValue({ tagIds: 'x' })
    await expect(tagPastSession({ request }, req)).rejects.toBeInstanceOf(BadAnswerError)
  })
})
