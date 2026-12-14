// Past sessions — PURE helpers behind PastSessionsPage.tsx: the scope filter (the session filters
// are `pastView` in src/shared/filters/pastFilters.ts, spec 2026-10-16), the three empty
// sentences, the `Memory:` line (memory phase 2), the error copy (open, resume by id, tag edits)
// and `openOrFocusPast`, the one open step every Open of a record shares (its caller passes the
// store's open and focus). The name filter and the relative time live in
// src/shared/pastSessionView.ts (the phone uses them too) and are re-exported here.
// No React, no store.
import { formatVersion, MIN_CLAUDE_VERSION } from '../../../../shared/launch/claudeVersion'
import type { PastSession, PastSessionOpenResult } from '../../../../shared/ipc/contract'
import { PAST_TAG_REFUSAL_COPY, pastTagRefusalCopy } from '../../../../shared/copy/tagTerms'
import { tagRefusalCode } from '../../lib/tagRefusalCopy'
import { NO_PAST_MATCH } from '../../../../shared/copy/filterTerms'

export { filterPastByName, relativeEnded } from '../../../../shared/pastSessionView'

/** The two ScopeFilter values this dialog offers: every record has a workspace, so there is no
 *  `global`, and the workspace-delete cascade makes `orphans` unreachable. */
export type PastScope = 'all' | `ws:${string}`

export function filterPastByScope(rows: PastSession[], scope: PastScope): PastSession[] {
  if (scope === 'all') return rows
  const id = scope.slice('ws:'.length)
  return rows.filter((r) => r.workspaceId === id)
}

/** Three different nothings, three different sentences (design.md "Scoped lists"): no history at
 *  all, none in the picked workspace, or none matching the search box and the filters. The third
 *  names no query: a filter alone can empty the list. */
export function pastSessionsEmptyCopy(total: number, scoped: number): string {
  if (total === 0) return 'No past sessions yet.'
  if (scoped === 0) return 'No past sessions in this workspace.'
  return NO_PAST_MATCH
}

/** `4 specifics`, `1 fact`: a count and its word, in the singular for 1. */
function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** `Memory: 4 specifics, 1 fact, 2 tasks, 1 episode` / `Memory: nothing new` / `Memory: failed` /
 *  `Memory: saving…` / `Memory: off`; null for a record with no `memory` field. The counts are
 *  what the saves WROTE (an update counts too), a 0 part left out; a save that wrote nothing
 *  reads `nothing new`. */
export function pastMemoryLine(memory: PastSession['memory']): string | null {
  if (memory === undefined) return null
  switch (memory.state) {
    case 'saved': {
      const parts = [
        ...(memory.specifics > 0 ? [counted(memory.specifics, 'specific', 'specifics')] : []),
        ...(memory.facts > 0 ? [counted(memory.facts, 'fact', 'facts')] : []),
        ...(memory.tasks > 0 ? [counted(memory.tasks, 'task', 'tasks')] : []),
        ...(memory.episodes > 0 ? [counted(memory.episodes, 'episode', 'episodes')] : [])
      ]
      return `Memory: ${parts.length === 0 ? 'nothing new' : parts.join(', ')}`
    }
    case 'nothing':
      return 'Memory: nothing new'
    case 'failed':
      return 'Memory: failed'
    case 'saving':
      return 'Memory: saving…'
    case 'off':
      return 'Memory: off'
  }
}

const ERROR_COPY = {
  // The same words a refused Past tag write shows for the same refusal (one owner: tagTerms.ts).
  not_found: PAST_TAG_REFUSAL_COPY.session_not_found,
  folder_missing: 'That folder no longer exists',
  already_open: PAST_TAG_REFUSAL_COPY.already_open,
  // UX-08 — claude deleted the conversation (its own history cleanup), or never wrote one.
  transcript_missing:
    'Claude no longer has this conversation. Forget it to remove it from the list',
  // UX-14 — a claude the app did not launch holds this conversation right now.
  session_running_elsewhere: 'This session is running in another terminal. Close it there first',
  // Spec 2026-09-29 §2.4 — main no longer shows a native box for a too-old claude.
  claude_version: `Update claude to ${formatVersion(MIN_CLAUDE_VERSION)} or newer to open a past session`
} satisfies Readonly<Record<string, string>>

// Resume by id — its own map, in match order (codes are matched with `includes`, so
// `workspace_not_found` must come before anything ending in `not_found`; Open's `not_found`
// cannot happen here: an id with a record runs Open, and Open found it).
const RESUME_BY_ID_COPY: Readonly<Record<string, string>> = {
  workspace_not_found: 'That workspace no longer exists',
  invalid_id: 'That is not a claude session id',
  transcript_missing: 'Claude has no conversation with that id',
  folder_missing: ERROR_COPY.folder_missing,
  already_open: ERROR_COPY.already_open,
  session_running_elsewhere: ERROR_COPY.session_running_elsewhere,
  claude_version: ERROR_COPY.claude_version
}

function copyForCode(
  err: unknown,
  copy: Readonly<Record<string, string>>,
  fallback: string
): string {
  const text = err instanceof Error ? err.message : ''
  for (const [code, line] of Object.entries(copy)) if (text.includes(code)) return line
  return fallback
}

/**
 * Never renders a raw message (design.md): a code maps to copy, anything else to the generic line.
 * Matched with `includes`, not `===` (the `copyFor` / `templateErrorMessage` precedent): Electron
 * wraps an invoke rejection as "Error invoking remote method '…': Error: folder_missing", so the
 * code is never the whole message in the real app.
 */
export function pastSessionErrorMessage(err: unknown): string {
  return copyForCode(err, ERROR_COPY, 'Could not open the session')
}

/** Resume by id's error copy — the same matching as Open, its own copy. */
export function resumeByIdErrorMessage(err: unknown): string {
  return copyForCode(err, RESUME_BY_ID_COPY, 'Could not resume the session')
}

/** The Past form's tag edit refusal (`session_not_found`, `already_open`, `tag_not_found`,
 *  `tag_out_of_scope`, `store_write_failed`): the shared Past refusal words (`tagTerms.ts`), the
 *  code read out of Electron's wrapped message by `tagRefusalCode`. */
export function pastSessionTagsErrorMessage(err: unknown): string {
  return pastTagRefusalCopy(tagRefusalCode(err, PAST_TAG_REFUSAL_COPY) ?? '')
}

/** Open's `already_open` refusal — the session is live on the board (spec Open step 3: the
 *  dialog takes the operator to its card). Matched like `pastSessionErrorMessage`, for the same
 *  Electron-wrapping reason. */
function isAlreadyOpenError(err: unknown): boolean {
  return err instanceof Error && err.message.includes('already_open')
}

/**
 * Open a record, or go to its live card (spec Open step 3; spec 2026-11-18, "Shared open step"):
 * `'opened'` when `open` resolves; on `already_open`, `'focused'` when `focus(id)` took the view to
 * the card. Anything else (and `already_open` for a card the renderer cannot show) is rethrown for
 * the caller's own error copy. Callers pass `focusLiveSession` as `focus`, so this file stays pure;
 * `tests/main/openOrFocusPast.guard.test.ts` keeps every caller on this step.
 */
export async function openOrFocusPast(
  open: () => Promise<PastSessionOpenResult>,
  focus: (id: string) => Promise<boolean>,
  id: string
): Promise<'opened' | 'focused'> {
  try {
    await open()
    return 'opened'
  } catch (err) {
    if (isAlreadyOpenError(err) && (await focus(id))) return 'focused'
    throw err
  }
}

/** UX-15 — the history drops the oldest record past the cap, so the dialog says there is one. */
export function pastSessionsCapNote(max: number): string {
  return `Keeps the ${max} most recent sessions`
}
