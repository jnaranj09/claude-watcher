// The phone remote's wire protocol (spec 2026-11-25 §7). One WebSocket per phone, one terminal
// viewed at a time. Every frame is JSON, checked with a `.strict()` schema: a bad frame gets
// `error {code:'bad_frame', path}` and is dropped (main logs the PATH and CODE only; terminal
// bytes and session content are never logged).
//
// Keepalive is NOT here: WebSocket ping/pong control frames (main pings, the phone's library
// pongs), so the protocol has no `ping` or `pong` frame.
//
// Pure shared module: the phone app imports it too.
import { z } from 'zod'
import { EnrichedSessionUpdatedSchema } from '../schemas/watchDelta'
import { FileOfferSchema, OFFERS_FRAME_MAX } from './files'
import { TagSchema } from '../schemas/tag'

/**
 * Checked in `hello`. A different version is `welcome {ok:false, code:'version_mismatch'}` carrying
 * the desktop's own `protocolVersion` and `appVersion`, so the phone can tell which side is older
 * and which app to update.
 */
export const PROTOCOL_VERSION = 10

/** The most tags one `tags` frame carries (the store has no cap): main sends the first ones in the
 *  phone's draw order (global first, then each workspace's, catalog order) and logs the cut. */
export const TAGS_FRAME_MAX = 500

/** The close code main sends right after `welcome {ok:false, code:'version_mismatch'}`. */
export const CLOSE_VERSION = 1008

/** Every code a frame can carry (spec §7 "Error codes", plus the command codes of §8). */
export const REMOTE_ERROR_CODES = [
  'bad_frame',
  'version_mismatch',
  'unknown_terminal',
  'not_viewing',
  'unknown_command',
  // Phone side only: the phone gives up on an `rpc` after 15 s. Main never sends it.
  'rpc_timeout',
  // The command codes (spec §8).
  'invalid_request',
  'arg_invalid',
  'prompt_too_long',
  // A template launch's prompt (spec 2026-12-14): the prompt is not the one the phone showed, its
  // shortcut link is broken, or a run on a template with no prompt.
  'prompt_changed',
  'template_prompt_broken',
  'template_has_no_prompt',
  'template_not_found',
  'template_workspace_gone',
  'folder_missing',
  'folder_not_recent',
  'claude_version',
  'hooks_unavailable',
  'not_dead',
  // Past-session Open refusals.
  'already_open',
  'transcript_missing',
  'session_running_elsewhere',
  'session_not_found',
  'workspace_not_found',
  'no_window',
  // Tag write refusals (`sessions.tag`, `past.tag`).
  'tag_not_found',
  'tag_out_of_scope',
  'store_write_failed',
  // Chat view (spec 2026-12-16): a stale cursor or item id, a copy text over the cap.
  'cursor_stale',
  'item_stale',
  'too_large',
  // Chat Send and Stop (spec 2026-12-22): the guarded send's refusals, then Stop's (which shares
  // `session_not_live`).
  'session_not_live',
  'claude_untested',
  'input_not_ready',
  'input_has_draft',
  'input_recent',
  'send_in_progress',
  'send_not_confirmed',
  'send_left_in_box',
  'input_no_room',
  'not_working',
  'stop_recent',
  'stop_menu_open',
  'internal'
] as const
export type RemoteErrorCode = (typeof REMOTE_ERROR_CODES)[number]
const CodeSchema = z.enum(REMOTE_ERROR_CODES)

export const TerminalIdSchema = z.string().min(1).max(200)
/** The most a single `input` frame may carry (a paste). */
export const INPUT_MAX = 256 * 1024
/** Same bounds as `CH.terminalResize` (`schemas/terminal.ts`): a view outside them is a bad frame. */
export const DimSchema = z.number().int().min(2).max(1000)

// ---- the board, as the phone sees it ----------------------------------------------------------

/** The board card the desktop shows, plus its `terminalId`. DERIVED from the one schema the board's
 *  deltas are validated against, so a field added to the card reaches the phone with it (a hand copy
 *  that is `.strict()` would drop every delta the day the card grew). */
export const RemoteSessionSchema = EnrichedSessionUpdatedSchema.omit({ type: true })
  .extend({
    /** The phone's handle for the session's terminal; it does not change on `/clear`. */
    terminalId: TerminalIdSchema
  })
  .strict()
export type RemoteSession = z.infer<typeof RemoteSessionSchema>

/** The board's delta with `terminalId` on the session it carries. A removal carries no terminal:
 *  its binding is gone by then. */
export const RemoteDeltaSchema = z.discriminatedUnion('type', [
  RemoteSessionSchema.extend({ type: z.literal('session.updated') }).strict(),
  z
    .object({
      type: z.literal('session.removed'),
      id: z.string().min(1),
      sessionName: z.string(),
      projectPath: z.string()
    })
    .strict()
])
export type RemoteDelta = z.infer<typeof RemoteDeltaSchema>

// ---- phone -> main ---------------------------------------------------------------------------

/** The `input` of an `rpc`: each part is checked by the command's own schema. */
const RpcInputSchema = z
  .object({
    params: z.record(z.string(), z.unknown()).optional(),
    query: z.record(z.string(), z.unknown()).optional(),
    body: z.unknown().optional()
  })
  .strict()

export const PhoneFrameSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('hello'),
      protocolVersion: z.number().int(),
      appVersion: z.string().max(64)
    })
    .strict(),
  z
    .object({
      type: z.literal('view'),
      terminalId: TerminalIdSchema.nullable(),
      cols: DimSchema,
      rows: DimSchema
    })
    .strict(),
  z
    .object({
      type: z.literal('input'),
      terminalId: TerminalIdSchema,
      data: z.string().max(INPUT_MAX)
    })
    .strict(),
  z
    .object({
      type: z.literal('rpc'),
      id: z.string().min(1).max(64),
      command: z.string().min(1).max(100),
      input: RpcInputSchema
    })
    .strict()
])
export type PhoneFrame = z.infer<typeof PhoneFrameSchema>

// ---- main -> phone ---------------------------------------------------------------------------

export const MainFrameSchema = z.union([
  z
    .object({
      type: z.literal('welcome'),
      ok: z.literal(true),
      protocolVersion: z.number().int(),
      appVersion: z.string()
    })
    .strict(),
  // `protocolVersion` and `appVersion` are the desktop's. Optional: a desktop from before they
  // were added sends the bare frame, and the phone reads that as "the desktop is older".
  z
    .object({
      type: z.literal('welcome'),
      ok: z.literal(false),
      code: z.literal('version_mismatch'),
      protocolVersion: z.number().int().optional(),
      appVersion: z.string().max(64).optional()
    })
    .strict(),
  z.object({ type: z.literal('state.snapshot'), sessions: z.array(RemoteSessionSchema) }).strict(),
  z.object({ type: z.literal('state.delta'), delta: RemoteDeltaSchema }).strict(),
  z
    .object({
      type: z.literal('terminal.snapshot'),
      terminalId: TerminalIdSchema,
      data: z.string()
    })
    .strict(),
  z
    .object({ type: z.literal('terminal.output'), terminalId: TerminalIdSchema, data: z.string() })
    .strict(),
  z
    .object({
      type: z.literal('terminal.exit'),
      terminalId: TerminalIdSchema,
      exitCode: z.number().int()
    })
    .strict(),
  z
    .object({
      type: z.literal('terminal.sizeOwner'),
      terminalId: TerminalIdSchema,
      owner: z.enum(['desktop', 'phone']),
      cols: DimSchema,
      rows: DimSchema
    })
    .strict(),
  z
    .object({
      type: z.literal('rpc.result'),
      id: z.string(),
      ok: z.literal(true),
      output: z.unknown()
    })
    .strict(),
  z
    .object({
      type: z.literal('rpc.result'),
      id: z.string(),
      ok: z.literal(false),
      status: z.number().int(),
      code: CodeSchema,
      path: z.string().optional()
    })
    .strict(),
  z
    .object({
      type: z.literal('alert'),
      terminalId: TerminalIdSchema,
      sessionId: z.string().min(1),
      kind: z.literal('needs-you'),
      title: z.string(),
      body: z.string()
    })
    .strict(),
  z.object({ type: z.literal('error'), code: CodeSchema, path: z.string().optional() }).strict(),
  // The whole offer list (files claude offered), sent after `welcome` and on every change.
  z
    .object({
      type: z.literal('files.offers'),
      offers: z.array(FileOfferSchema).max(OFFERS_FRAME_MAX)
    })
    .strict(),
  // The whole tag list, sent after `files.offers` and on every tags-store change.
  z.object({ type: z.literal('tags'), tags: z.array(TagSchema).max(TAGS_FRAME_MAX) }).strict(),
  // The Past store's listed records changed: the phone lists again. No payload (names and folders
  // are operator text); coalesced per socket in main.
  z.object({ type: z.literal('past.changed') }).strict(),
  // A live session's transcript grew (spec 2026-12-16): no payload but the terminal; the phone
  // pulls the newest chat page. Coalesced per socket and terminal in main.
  z.object({ type: z.literal('chat.changed'), terminalId: TerminalIdSchema }).strict(),
  // How long the viewed Working terminal has shown nothing new, in ms; null: main cannot tell
  // (ADR 0007). Never screen content.
  z
    .object({
      type: z.literal('chat.activity'),
      terminalId: TerminalIdSchema,
      quietMs: z.number().int().nonnegative().nullable()
    })
    .strict()
])
export type MainFrame = z.infer<typeof MainFrameSchema>
