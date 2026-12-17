// One transcript line → the entry and the step the backward walk takes from it (spec 2026-12-16
// "Main", `chatAdapter/` "Walk"). The step goes to `parentUuid`; on a `system` line with
// `subtype: compact_boundary` it goes to `logicalParentUuid` instead (D1). A null `parentUuid` on
// any other line is the start of the conversation. A uuid that is not uuid-shaped is no uuid: an
// item id and a cursor carry it, and their grammar needs one.
// Parses with `TranscriptEntrySchema` (the transcript boundary); a line that is not JSON or fails
// it is `ok: false`, which the caller counts. Nothing here logs.
import { CLAUDE_SESSION_ID_PATTERN } from '../../../shared/schemas/pastSession'
import {
  TranscriptEntrySchema,
  type TranscriptEntry
} from '../../../shared/schemas/transcriptEntry'

/** Where the walk goes after a line: to a parent uuid, the conversation's start, or nowhere it can
 *  follow (a parent that is not a uuid, a boundary with no logical parent). */
export type WalkStep = { kind: 'parent'; uuid: string } | { kind: 'start' } | { kind: 'broken' }

export type ParsedLine =
  | { ok: false }
  | {
      ok: true
      entry: TranscriptEntry
      uuid: string | null
      sidechain: boolean
      step: WalkStep
    }

const uuidOf = (v: unknown): string | null =>
  typeof v === 'string' && CLAUDE_SESSION_ID_PATTERN.test(v) ? v : null

function stepOf(entry: TranscriptEntry): WalkStep {
  if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
    const logical = uuidOf(entry.logicalParentUuid)
    return logical === null ? { kind: 'broken' } : { kind: 'parent', uuid: logical }
  }
  if (entry.parentUuid === null) return { kind: 'start' }
  // A missing `parentUuid` key (or one that is not a uuid) ends the walk as a gap on purpose:
  // only an explicit null is the conversation's start (fail closed).
  const parent = uuidOf(entry.parentUuid)
  return parent === null ? { kind: 'broken' } : { kind: 'parent', uuid: parent }
}

export function parseLine(text: string): ParsedLine {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false } // counted by the caller (`chat_lines_skipped`)
  }
  const parsed = TranscriptEntrySchema.safeParse(raw)
  if (!parsed.success) return { ok: false }
  const entry = parsed.data
  return {
    ok: true,
    entry,
    uuid: uuidOf(entry.uuid),
    sidechain: entry.isSidechain === true,
    step: stepOf(entry)
  }
}
