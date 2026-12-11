// I21, the store part: the phone's Past filters are kept per workspace (set in A, not in B, back in
// A again), in memory, and `Clear all` empties the four Past types.
import { beforeEach, describe, expect, it } from 'vitest'
import { NO_FILTERS, type SessionFilters } from '@shared/filters/sessionFilters'
import { usePastFiltersStore } from './pastFiltersStore'

const PICKED: SessionFilters = {
  ...NO_FILTERS,
  tagIds: ['t1'],
  folders: ['/w/api'],
  launched: { kind: 'preset', range: 'today' },
  ended: { kind: 'on', day: '2026-12-08' }
}

describe('usePastFiltersStore (I21)', () => {
  beforeEach(() => usePastFiltersStore.setState({ byWorkspace: {} }))

  it('starts with no filters in any workspace', () => {
    expect(usePastFiltersStore.getState().get('a')).toEqual(NO_FILTERS)
  })

  it('keeps filters per workspace: set in A, not in B, back in A again', () => {
    const s = usePastFiltersStore.getState()
    s.set('a', PICKED)
    expect(usePastFiltersStore.getState().get('b')).toEqual(NO_FILTERS)
    usePastFiltersStore.getState().set('b', { ...NO_FILTERS, folders: ['/w/web'] })
    expect(usePastFiltersStore.getState().get('a')).toEqual(PICKED)
    expect(usePastFiltersStore.getState().get('b').folders).toEqual(['/w/web'])
  })

  it('Clear all empties the four Past types of that workspace only', () => {
    usePastFiltersStore.getState().set('a', PICKED)
    usePastFiltersStore.getState().set('b', PICKED)
    usePastFiltersStore.getState().clearAll('a')
    const a = usePastFiltersStore.getState().get('a')
    expect(a.tagIds).toEqual([])
    expect(a.folders).toEqual([])
    expect(a.launched).toBeNull()
    expect(a.ended).toBeNull()
    expect(usePastFiltersStore.getState().get('b')).toEqual(PICKED)
  })
})
