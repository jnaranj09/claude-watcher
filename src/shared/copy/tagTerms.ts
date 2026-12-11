// Tag write refusal words both apps show (spec 2026-12-10 phone tags, Shared). CODE-keyed maps: the
// phone gets exact codes; the desktop keeps its substring-matching wrapper over these for
// Electron's wrapped errors. Never a raw message.
import { STORE_WRITE_FAILED_COPY } from './storageTerms'

export const TAG_WRITE_FALLBACK = 'Could not update tags.'

/** A refused tag toggle on a PAST record. */
export const PAST_TAG_REFUSAL_COPY: Readonly<Record<string, string>> = {
  tag_not_found: 'That tag no longer exists.',
  session_not_found: 'That session is no longer in the history',
  already_open: 'That session is already open',
  store_write_failed: STORE_WRITE_FAILED_COPY
}

/** A refused tag toggle on a LIVE session. */
export const LIVE_TAG_REFUSAL_COPY: Readonly<Record<string, string>> = {
  session_not_found: 'That session is no longer running.',
  tag_not_found: 'That tag no longer exists.'
}

function lookup(copy: Readonly<Record<string, string>>, code: string): string {
  return Object.hasOwn(copy, code) ? (copy[code] ?? TAG_WRITE_FALLBACK) : TAG_WRITE_FALLBACK
}

export function pastTagRefusalCopy(code: string): string {
  return lookup(PAST_TAG_REFUSAL_COPY, code)
}

export function liveTagRefusalCopy(code: string): string {
  return lookup(LIVE_TAG_REFUSAL_COPY, code)
}
