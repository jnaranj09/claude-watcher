import { describe, expect, it } from 'vitest'
import { filterPastByName, relativeEnded } from './pastSessionView'

describe('relativeEnded', () => {
  const now = 1_700_000_000_000
  it('reads just now under a minute', () => {
    expect(relativeEnded(now - 59_000, now)).toBe('just now')
  })
  it('reads minutes, hours and days', () => {
    expect(relativeEnded(now - 60_000, now)).toBe('1 min ago')
    expect(relativeEnded(now - 2 * 3_600_000, now)).toBe('2 h ago')
    expect(relativeEnded(now - 3 * 86_400_000, now)).toBe('3 d ago')
  })
  it('reads a locale date from 30 days', () => {
    const t = now - 30 * 86_400_000
    expect(relativeEnded(t, now)).toBe(new Date(t).toLocaleDateString())
  })
})

describe('filterPastByName', () => {
  const rows = [{ name: 'Fix API' }, { name: 'docs' }]
  it('trims and ignores case', () => {
    expect(filterPastByName(rows, '  api ')).toEqual([{ name: 'Fix API' }])
  })
  it('returns every row for a blank query', () => {
    expect(filterPastByName(rows, '   ')).toEqual(rows)
  })
})
