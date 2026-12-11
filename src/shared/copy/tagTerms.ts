// Tag write refusal words both apps show (spec 2026-12-10 phone tags, Shared). Maps keyed by
// `TagWriteRefusal` (`schemas/tag.ts`), so an unknown code does not compile: the phone gets exact
// codes; the desktop keeps its substring-matching wrapper over these for Electron's wrapped
// errors. Never a raw message.
import type { TagWriteRefusal } from '../schemas/tag'
import { STORE_WRITE_FAILED_COPY } from './storageTerms'

/** Words both apps type for tags (spec 2026-12-10 phone tags, `## Copy`): the Tags label and the
 *  global scope's name. One owner. */
export const TAGS_LABEL = 'Tags'
export const GLOBAL_LABEL = 'Global'

export const TAG_WRITE_FALLBACK = 'Could not update tags.'

/** `tag_not_found`, wherever a tag write meets a deleted tag (the Tags dialog's save too). */
export const TAG_NOT_FOUND_COPY = 'That tag no longer exists.'

/** A refused tag toggle on a PAST record. `as const`, so the desktop's Open copy can read the same
 *  words for the same codes. */
export const PAST_TAG_REFUSAL_COPY = {
  tag_not_found: TAG_NOT_FOUND_COPY,
  session_not_found: 'That session is no longer in the history',
  already_open: 'That session is already open',
  store_write_failed: STORE_WRITE_FAILED_COPY
} as const satisfies Partial<Record<TagWriteRefusal, string>>

/** A refused tag toggle on a LIVE session. */
export const LIVE_TAG_REFUSAL_COPY: Readonly<Record<string, string>> = {
  session_not_found: 'That session is no longer running.',
  tag_not_found: TAG_NOT_FOUND_COPY
} satisfies Partial<Record<TagWriteRefusal, string>>

function lookup(copy: Readonly<Record<string, string>>, code: string): string {
  return Object.hasOwn(copy, code) ? (copy[code] ?? TAG_WRITE_FALLBACK) : TAG_WRITE_FALLBACK
}

export function pastTagRefusalCopy(code: string): string {
  return lookup(PAST_TAG_REFUSAL_COPY, code)
}

export function liveTagRefusalCopy(code: string): string {
  return lookup(LIVE_TAG_REFUSAL_COPY, code)
}
