// Filter bar copy. The board's "why is this empty" sentence comes first, shared by the empty board
// (`.`) and an empty column (` here.`), so the two always name the same cause. design.md: three
// nothings, three answers — a board emptied by the search or the filters must never read like an
// empty one. The pills, the day rows, the type names and the remove labels follow (the shared
// ones come from `shared/copy/filterTerms.ts`).

import type { FilterType, TimePick } from './sessionFilters'
import { GOAL_TERMS, MEMORY_TERMS } from '../copy/terms'
import {
  FILTER_TYPE_LABEL as PAST_TYPE_LABEL,
  removeFilterLabel as removeLabel,
  timePillText as timePill
} from '../../../shared/copy/filterTerms'

// The words the phone shares live in `src/shared/copy/filterTerms.ts` (one owner); re-exported here
// so the renderer's imports stay. This file adds the desktop-only types' labels.
export {
  folderName,
  formatDay,
  parentPath,
  TIME_RANGE_LABEL,
  timePickRowLabel
} from '../../../shared/copy/filterTerms'

/** `No sessions match the filters and “dep”` — names what hides the cards: the filters, the
 *  search, or both. `query` is the search text as typed; trimmed here. Ends WITHOUT punctuation. */
export function hiddenByFilterSentence(filtersOn: boolean, query: string): string {
  const q = query.trim()
  if (q === '') return 'No sessions match the filters'
  return filtersOn ? `No sessions match the filters and “${q}”` : `No sessions match “${q}”`
}

/** How to get every card back, naming each control that is hiding some. */
export function clearFilterHint(filtersOn: boolean, query: string): string {
  const searching = query.trim() !== ''
  if (searching && filtersOn) return 'Clear the search or remove a filter to see every session.'
  if (searching) return 'Clear the search to see every session.'
  return 'Remove a filter to see every session.'
}

/** The type menu's rows and the pills' first word. Same words as the Active / Past form labels. */
export const FILTER_TYPE_LABEL: Readonly<Record<FilterType, string>> = {
  ...PAST_TYPE_LABEL,
  goal: GOAL_TERMS.filterLabel,
  session: 'Session',
  updated: 'Updated',
  sessionDeleted: MEMORY_TERMS.sessionDeleted
}

/** The types whose values are a `TimePick`. */
export type TimeFilterType = 'launched' | 'ended' | 'updated'

/** The time pill: `Launched today`, `Ended in last 7 days`, `Updated on Wed, Oct 14`, … */
export function timePillText(type: TimeFilterType, pick: TimePick): string {
  return timePill(FILTER_TYPE_LABEL[type], pick)
}

export function removeFilterLabel(type: FilterType): string {
  return removeLabel(FILTER_TYPE_LABEL[type])
}
