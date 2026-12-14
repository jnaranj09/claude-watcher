// `tagsInDrawOrder` keeps the workspace's own tags and drops every other workspace's.
import { describe, expect, it } from 'vitest'
import { tagsInDrawOrder } from './tagScope'

describe('tagsInDrawOrder', () => {
  it('drops the tags of another workspace and keeps the shown one after the global ones', () => {
    const tags = [
      { id: 'other', workspaceId: 'w2' },
      { id: 'mine', workspaceId: 'w1' },
      { id: 'g', workspaceId: null }
    ]
    expect(tagsInDrawOrder(tags, 'w1').map((t) => t.id)).toEqual(['g', 'mine'])
    expect(tagsInDrawOrder(tags, 'w3').map((t) => t.id)).toEqual(['g'])
  })
})
