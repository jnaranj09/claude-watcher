// `folders.recent` (spec 2026-11-25 §8): the distinct `projectPath` values of live and archived
// sessions, newest first, at most 10, computed by main from its own records.
import { describe, expect, it } from 'vitest'
import { recentFolders } from './recentFolders'

describe('recentFolders', () => {
  it('is distinct and newest first across live and archived sessions', () => {
    expect(
      recentFolders(
        [
          { folder: '/a', at: 10 },
          { folder: '/b', at: 30 }
        ],
        [
          { folder: '/a', at: 50 }, // /a was used again, later
          { folder: '/c', at: 20 }
        ]
      )
    ).toEqual(['/a', '/b', '/c'])
  })

  it('keeps at most 10', () => {
    const many = Array.from({ length: 15 }, (_v, i) => ({ folder: `/f${i}`, at: i }))
    const out = recentFolders(many, [])
    expect(out).toHaveLength(10)
    expect(out[0]).toBe('/f14')
  })

  it('skips an empty folder', () => {
    expect(recentFolders([{ folder: '', at: 5 }], [])).toEqual([])
  })

  it('a record with no time sorts last', () => {
    expect(
      recentFolders(
        [
          { folder: '/old', at: 0 },
          { folder: '/new', at: 1 }
        ],
        []
      )
    ).toEqual(['/new', '/old'])
  })
})
