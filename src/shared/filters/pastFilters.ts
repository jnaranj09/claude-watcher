// Past-row filtering both apps share (spec 2026-12-10 phone tags, Shared; invariant I13): the
// desktop Past page and the phone's Past screen call the ONE `pastView`, so the same rows, query,
// filters, tag list and clock give the same rows. Pure: no React, no store; time comes in as `now`.
import { filterPastByName } from '../pastSessionView'
import { effectiveFilters, matchesFilters, type SessionFilters } from './sessionFilters'
import { folderName, parentPath } from '../copy/filterTerms'

/** The filter types the Past page offers, in pill order. */
export const PAST_FILTER_TYPES = ['tag', 'folder', 'launched', 'ended'] as const

export type PastFilterType = (typeof PAST_FILTER_TYPES)[number]

/** What a `PastSession` and a `RemotePastSession` both have. */
export interface PastFilterRow {
  cwd: string
  tagIds: readonly string[]
  launchedAt: number
  endedAt: number
}

/** The session filters over Past rows: folder = `cwd`. */
export function filterPastRows<R extends PastFilterRow>(
  rows: readonly R[],
  filters: SessionFilters,
  now: number
): R[] {
  return rows.filter((r) =>
    matchesFilters(
      { folder: r.cwd, tagIds: r.tagIds, launchedAt: r.launchedAt, endedAt: r.endedAt },
      filters,
      now
    )
  )
}

/** The distinct folders of `rows`, by name then path, with the pieces a folder row shows. */
export function folderOptions(
  rows: readonly Pick<PastFilterRow, 'cwd'>[]
): { path: string; name: string; parent: string }[] {
  return [...new Set(rows.map((r) => r.cwd))]
    .map((path) => ({ path, name: folderName(path), parent: parentPath(path) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path))
}

/** The rows a Past list shows: the name search AND the filters (a picked tag outside
 *  `visibleTagIds` drops out, `effectiveFilters`). */
export function pastView<R extends PastFilterRow & { name: string }>(a: {
  rows: readonly R[]
  query: string
  filters: SessionFilters
  visibleTagIds: ReadonlySet<string>
  now: number
}): R[] {
  return filterPastRows(
    filterPastByName(a.rows, a.query),
    effectiveFilters(a.filters, a.visibleTagIds),
    a.now
  )
}
