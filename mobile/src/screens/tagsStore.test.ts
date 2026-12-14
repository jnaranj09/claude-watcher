// I12: the phone draws only tags it knows, in its workspace, global first; a bad `tags` frame
// never wipes the last good list and never logs a value.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tag } from '@shared/schemas/tag'
import { selectChipTags, selectVisibleTags, useTagsStore } from './tagsStore'

const tag = (id: string, workspaceId: string | null): Tag => ({
  id,
  name: `name-${id}`,
  color: 'blue',
  workspaceId
})

describe('tagsStore (I12)', () => {
  beforeEach(() => useTagsStore.getState().clear())
  afterEach(() => vi.restoreAllMocks())

  it('starts as null (no frame yet) and clear returns to null', () => {
    expect(useTagsStore.getState().tags).toBeNull()
    useTagsStore.getState().apply([tag('a', null)])
    useTagsStore.getState().clear()
    expect(useTagsStore.getState().tags).toBeNull()
  })

  it('a bad frame keeps the last good list', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const good = [tag('a', null)]
    useTagsStore.getState().apply(good)
    useTagsStore.getState().apply([{ id: 'x' }])
    useTagsStore.getState().apply('nope')
    expect(useTagsStore.getState().tags).toEqual(good)
  })

  it('a bad frame before any good one leaves null', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    useTagsStore.getState().apply(42)
    expect(useTagsStore.getState().tags).toBeNull()
  })

  it('a list over the frame cap is a bad frame', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    useTagsStore.getState().apply(Array.from({ length: 501 }, (_v, i) => tag(`t${i}`, null)))
    expect(useTagsStore.getState().tags).toBeNull()
  })

  it('logs the code only: a canary name in a bad frame never reaches a log', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    useTagsStore.getState().apply([{ id: 'a', name: 'CANARY-NAME', color: 'not-a-colour' }])
    expect(warn).toHaveBeenCalledWith('[claude-watcher][tags] code=tags_frame_invalid')
    const logged = JSON.stringify([...warn.mock.calls, ...log.mock.calls, ...error.mock.calls])
    expect(logged).not.toContain('CANARY')
  })

  const all = [
    tag('w1a', 'w1'),
    tag('g1', null),
    tag('w2a', 'w2'),
    tag('g2', null),
    tag('w1b', 'w1')
  ]

  it('a tag of another workspace is not visible; global comes first, then the workspace', () => {
    expect(selectVisibleTags(all, 'w1').map((t) => t.id)).toEqual(['g1', 'g2', 'w1a', 'w1b'])
  })

  it('null (no list yet) shows nothing', () => {
    expect(selectVisibleTags(null, 'w1')).toEqual([])
    expect(selectChipTags(null, 'w1', ['g1'])).toEqual([])
  })

  it('a tagIds entry not in the list, or out of scope, draws nothing; chips keep draw order', () => {
    expect(
      selectChipTags(all, 'w1', ['w1b', 'ghost', 'w2a', 'g2', 'w1a']).map((t) => t.id)
    ).toEqual(['g2', 'w1a', 'w1b'])
  })
})
