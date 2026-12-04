import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('folders.recent', () => {
  it('answers the recent folders main computed', async () => {
    rig = await startTestRemote({
      context: makeFakeContext({ recentFolders: ['/work/api', '/work/web'] }).ctx
    })
    const r = await rig.rpc('folders.recent')
    expect(r).toMatchObject({ ok: true, output: { folders: ['/work/api', '/work/web'] } })
  })
})
