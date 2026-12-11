// Filter words both apps show (spec 2026-12-10 phone tags, Shared): the four Past filter types,
// the time ranges, the day hints, the day picker's arrows, weekdays and day names, the pills, the
// `Filter` button name and the count line. The desktop's `lib/filterCopy.ts` adds its own types
// (Goal, Session, Updated, Memory's) and re-exports the rest. One owner per string.
import type { TimePick, TimeRange } from '../filters/sessionFilters'
import { dayWindow } from '../filters/sessionFilters'
import type { PastFilterType } from '../filters/pastFilters'

export const TIME_RANGE_LABEL: Readonly<Record<TimeRange, string>> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days'
}

/** The type menu's rows and the pills' first word, for the four Past types. */
export const FILTER_TYPE_LABEL: Readonly<Record<PastFilterType, string>> = {
  tag: 'Tag',
  folder: 'Folder',
  launched: 'Launched',
  ended: 'Ended'
}

/** The calendar's hint under the grid, by mode. */
export const DAY_HINT = {
  on: 'Pick one day.',
  since: 'From the picked day up to today.'
} as const

/** The day picker's month arrows (TalkBack / `aria-label`). */
export const MONTH_NAV_LABEL = { prev: 'Previous month', next: 'Next month' } as const

/** The month arrows' glyphs (what the arrow shows; its name is `MONTH_NAV_LABEL`). */
export const MONTH_NAV_GLYPH = { prev: '‹', next: '›' } as const

/** The day picker's column heads, Monday first. */
export const WEEKDAY_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const

const LONG_DAY: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric'
}

/** A day cell's name in the operator's locale (`Tuesday, December 8, 2026` in en-US). */
export function longDayLabel(day: string): string {
  return new Date(dayWindow(day).start).toLocaleDateString(undefined, LONG_DAY)
}

/** The Past page's empty sentence when the search or the filters hide every row. */
export const NO_PAST_MATCH = 'No past sessions match your search or filters.'

const DAY_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }

/** The day in the operator's locale (`Wed, Oct 14` in en-US). */
export function formatDay(day: string): string {
  return new Date(dayWindow(day).start).toLocaleDateString(undefined, DAY_FORMAT)
}

/** The time pill: `Launched today`, `Ended in last 7 days`, `Ended on Wed, Oct 14`, … `word` is the
 *  type's label (a surface with more types passes its own). */
export function timePillText(word: string, pick: TimePick): string {
  switch (pick.kind) {
    case 'preset':
      return pick.range === 'today'
        ? `${word} today`
        : `${word} in ${TIME_RANGE_LABEL[pick.range].toLowerCase()}`
    case 'on':
      return `${word} on ${formatDay(pick.day)}`
    case 'since':
      return `${word} since ${formatDay(pick.day)}`
    default: {
      const unreachable: never = pick
      return unreachable
    }
  }
}

/** The `On a day` / `Since a day` rows: they name the current pick when it is theirs. */
export function timePickRowLabel(pick: TimePick | null, mode: 'on' | 'since'): string {
  if (pick !== null && pick.kind === mode) {
    return `${mode === 'on' ? 'On' : 'Since'} ${formatDay(pick.day)}`
  }
  return mode === 'on' ? 'On a day' : 'Since a day'
}

/** The pill's remove button: `Remove the tag filter`. `word` is the type's label. */
export function removeFilterLabel(word: string): string {
  return `Remove the ${word.toLowerCase()} filter`
}

/** A tag pill's remove button (the phone's active filter row): `Remove the <name> tag filter`.
 *  `name` is the tag's own name, kept as typed. */
export function removeTagFilterLabel(name: string): string {
  return `Remove the ${name} tag filter`
}

/** The folder pill: `Folder is api` / `Folder is any of api, web` (`names` in the pill's order). */
export function folderPillText(names: readonly string[]): string {
  const word = FILTER_TYPE_LABEL.folder
  return names.length > 1 ? `${word} is any of ${names.join(', ')}` : `${word} is ${names.join('')}`
}

/** A folder's last path segment (the pill and the row's main text). */
export function folderName(path: string): string {
  const trimmed = path.replace(/\/+$/, '')
  return trimmed === '' ? '/' : trimmed.slice(trimmed.lastIndexOf('/') + 1)
}

/** `/home/u/api` → `/home/u`: the quieter second half of a folder row. */
export function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, '')
  const cut = trimmed.lastIndexOf('/')
  if (cut < 0) return ''
  return cut === 0 ? '/' : trimmed.slice(0, cut)
}

/** The `Filter` button's word, and the phone's filter sheet title. */
export const FILTER_LABEL = 'Filter'

/** The `Filter` button's accessible name: `Filter` / `Filter, 2 on` (`n` = types on). */
export function filterButtonLabel(n: number): string {
  return n > 0 ? `${FILTER_LABEL}, ${n} on` : FILTER_LABEL
}

/** `3 shown · 2 hidden`. */
export function countLine(shown: number, hidden: number): string {
  return `${shown} shown · ${hidden} hidden`
}
