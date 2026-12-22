// Past sessions (D-7) — the archived-session record and its file/IPC boundaries. OUR shape:
// `.strict()` (state only — no prompt, no latestMessage, no pendingToolInput, no pid; the same
// rule as the API's ApiSession). NEVER log a record value: `name` is operator text and `cwd` is
// the filesystem layout — log issue path + code only.
import { z } from 'zod'
import { SessionNameSchema } from './launch'
import { TagIdSchema } from './tag'
import { WorkspaceIdSchema } from './workspace'

/** Not `.uuid()` — existence is the store's call (`not_found`), same reasoning as TemplateIdSchema. */
export const PastSessionIdSchema = z.string().min(1)

const MemoryCountSchema = z.number().int().nonnegative().default(0)

/** Memory (phase 2): how saving memory from this session went. State and counts only, never
 *  memory text. Every key but `state` defaults, so a new count stays additive on v1.
 *  A test keeps this export on purpose. */
export const PastSessionMemorySchema = z
  .object({
    state: z.enum(['saving', 'saved', 'nothing', 'failed', 'off']),
    specifics: MemoryCountSchema,
    facts: MemoryCountSchema,
    tasks: MemoryCountSchema,
    episodes: MemoryCountSchema,
    /** The episode written for this session, when one was. */
    episodeId: z.string().min(1).nullable().default(null)
  })
  .strict()
export type PastSessionMemory = z.infer<typeof PastSessionMemorySchema>

export const PastSessionSchema = z
  .object({
    /** Claude's LATEST session id (D-8) — a `/clear` re-keys the card, and the archive writes
     *  the id the card ended under, so Open resumes the current conversation. */
    id: PastSessionIdSchema,
    /** The card name when it left the board. */
    name: SessionNameSchema,
    /** The launch folder — `claude --resume` runs there. */
    cwd: z.string().min(1),
    /** Tied by id, never by name: a workspace rename changes nothing; a workspace delete
     *  cascades (the store's `removeByWorkspace`). */
    workspaceId: WorkspaceIdSchema,
    /** `.default([])` is the additive-field rule: a record written without it must still load. */
    tagIds: z.array(z.string().min(1)).default([]),
    launchedAt: z.number().int().nonnegative(),
    /** For a `live` record: the last time main saw the card (refreshed at most once a minute),
     *  which becomes the end time if the app dies without archiving it (UX-01). */
    endedAt: z.number().int().nonnegative(),
    /** Present (and `true`) ONLY while the card is on the board (UX-01, UX-02). Written at launch
     *  so a crash, SIGKILL or power loss still leaves a record; the next start turns it into a
     *  normal one. The dialog never lists a live record and the 200 cap never evicts one.
     *  Optional, not `.default(false)`: absent = ended, and the file stays version 1. */
    live: z.literal(true).optional(),
    /** Claude's own transcript for this id, from the hook payload's `transcript_path` (UX-08).
     *  Open refuses with `transcript_missing` when it is gone. A record without it (older
     *  records, or a session no hook ever reached) is not checked. Never logged. */
    transcriptPath: z.string().min(1).optional(),
    /** Present (and `true`) when `mark_task_done` (the goals MCP tool) ran without asking for the
     *  session, so a Resume after a restart pre-allows it again (the server itself comes back on
     *  every resume). A flag only: no task ids or
     *  titles (the links live in the goals store). Optional like `live`: absent = off, v1. */
    tasksMarkDone: z.literal(true).optional(),
    /** Scripted sessions (ADR 0005): the card's `scripted` and `canSend`, so a Resume keeps
     *  them. Flags only. Absent = off, v1. */
    scripted: z.literal(true).optional(),
    canSend: z.literal(true).optional(),
    /** Memory (phase 2): absent = a record no save has touched. On the wire only: main keeps it in
     *  its own file (`PastSessionsMemoryFileSchema`) and merges it in when records are read, so
     *  the Past sessions file stays one an older build reads (R50). A file an earlier build of
     *  phase 2 wrote may still hold it here: the store moves it out at load. A later `archive`
     *  of the same id keeps it until the new end sets it. */
    memory: PastSessionMemorySchema.optional()
  })
  .strict()
export type PastSession = z.infer<typeof PastSessionSchema>

/** `past-sessions:forget` and `past-sessions:open` args. */
export const PastSessionForgetSchema = z.object({ id: PastSessionIdSchema })
export type PastSessionForgetRequest = z.infer<typeof PastSessionForgetSchema>
/** `past-sessions:changed` payload (main → renderer): empty. It carries no record (names and
 *  folders are operator text); an open Past page lists again through `past-sessions:list`. */
export const PastSessionsChangedSchema = z.object({}).strict()
export const PastSessionOpenSchema = z.object({ id: PastSessionIdSchema })
export type PastSessionOpenRequest = z.infer<typeof PastSessionOpenSchema>

/** A Past session as the phone sees it. State only: the phone never gets the workspace,
 *  transcript path or memory. Its tag ids and launch time are sent on purpose (phone tags and
 *  filters, owner 2026-12-10). `.strict()`, so a field added to the record never reaches the phone
 *  by accident. Never logged (name and folder are operator text). */
export const RemotePastSessionSchema = z
  .object({
    id: PastSessionIdSchema,
    name: SessionNameSchema,
    cwd: z.string().min(1),
    endedAt: z.number().int().nonnegative(),
    tagIds: z.array(TagIdSchema),
    launchedAt: z.number()
  })
  .strict()
export type RemotePastSession = z.infer<typeof RemotePastSessionSchema>

/** `past.list` body: the workspace the phone shows. */
export const PastListBodySchema = z.object({ workspaceId: WorkspaceIdSchema }).strict()
/** `past.list` output. */
export const PastListOutputSchema = z
  .object({ sessions: z.array(RemotePastSessionSchema) })
  .strict()
export type PastListOutput = z.infer<typeof PastListOutputSchema>

/** `past.open` body: the record id only. Main resolves folder, name, workspace and tags itself. */
export const PastOpenBodySchema = PastSessionOpenSchema.strict()

/** UX-10 — `past-sessions:resume-terminal`: resume what a DEAD terminal last ran. Only the
 *  terminal id crosses: main resolves the session id from its own launch record. */
export const PastSessionResumeTerminalSchema = z.object({ terminalId: z.string().min(1) }).strict()
export type PastSessionResumeTerminalRequest = z.infer<typeof PastSessionResumeTerminalSchema>

/** A claude session id as claude writes it (`--session-id`, `<id>.jsonl`). Case-insensitive: a
 *  paste may be upper case. Also the transcript lookup's guard (claudeTranscript.ts): it never
 *  builds a path from anything else. */
export const CLAUDE_SESSION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `past-sessions:import` — Resume by id: a claude session the app did not launch. Only the id
 *  and the ACTIVE workspace cross; main reads the folder and the name from claude's transcript.
 *  The renderer trims; a padded id fails here. */
export const PastSessionImportSchema = z
  .object({
    id: z.string().regex(CLAUDE_SESSION_ID_PATTERN),
    workspaceId: WorkspaceIdSchema
  })
  .strict()
export type PastSessionImportRequest = z.infer<typeof PastSessionImportSchema>

export const PAST_SESSIONS_FILE_VERSION = 1 as const
/** Newest first; the 201st archive drops the oldest (D-9). */
export const PAST_SESSIONS_MAX = 200
/** UX-03 — records whose workspace is gone are HIDDEN and kept for a workspaces-backup restore.
 *  They do not count toward `PAST_SESSIONS_MAX` (a row the dialog cannot show must never evict one
 *  it can), so they carry their own cap: past it the oldest hidden record is dropped. */
export const PAST_SESSIONS_HIDDEN_MAX = 200

export const PastSessionsFileSchema = z.object({
  version: z.literal(PAST_SESSIONS_FILE_VERSION),
  sessions: z.array(PastSessionSchema)
})
export type PastSessionsFile = z.infer<typeof PastSessionsFileSchema>

export const EMPTY_PAST_SESSIONS_FILE: PastSessionsFile = {
  version: PAST_SESSIONS_FILE_VERSION,
  sessions: []
}

/** R50: `claude-watcher-past-sessions-memory.json`, each record's `memory` by record id. Its own
 *  file, so a Past sessions record never carries a key an older build's `.strict()` record
 *  refuses. An entry goes when its record goes. */
export const PAST_SESSIONS_MEMORY_FILE_VERSION = 1 as const
export const PastSessionsMemoryFileSchema = z.object({
  version: z.literal(PAST_SESSIONS_MEMORY_FILE_VERSION),
  records: z.record(PastSessionIdSchema, PastSessionMemorySchema)
})
export type PastSessionsMemoryFile = z.infer<typeof PastSessionsMemoryFileSchema>
