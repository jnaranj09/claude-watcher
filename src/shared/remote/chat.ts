// The phone Chat view's wire (spec 2026-12-16 "Wire (protocol v7)", ADR 0003, ADR 0004). Bodies,
// answers, `ChatItem`, `ChatBlock` and the caps; main and the phone parse with these.
// Pure shared module: the phone app imports it too. No path crosses the wire (I6): a target is a
// terminal id or a session UUID, and every body is `.strict()`.
import { z } from 'zod'
import { CLAUDE_SESSION_ID_PATTERN } from '../schemas/pastSession'
import { TerminalIdSchema } from './protocol'

const KIB = 1024

/** One `chat.page` answer, serialized JSON bytes. */
export const CHAT_PAGE_BYTES_MAX = 512 * KIB
/** `raw` and `prompt.text` per item, UTF-8 bytes. */
export const CHAT_ITEM_TEXT_MAX = 32 * KIB
/** The text given to `marked` per item. */
export const CHAT_LEX_MAX = 16 * KIB
/** Total lexer time per page, ms. */
export const CHAT_PAGE_LEX_MS = 150
/** Lexed items kept, all sessions together. */
export const CHAT_LEX_CACHE_MAX = 2000
/** One `chat.item` text. */
export const CHAT_COPY_MAX = 768 * KIB
/** File bytes read per page. */
export const CHAT_PAGE_READ_MAX = 8 * KIB * KIB
/** One line on the backward walk. */
export const CHAT_LINE_MAX = 4 * KIB * KIB
/** One backward read. */
export const CHAT_CHUNK_BYTES = 64 * KIB
/** Block nesting and span nesting, each. */
export const CHAT_BLOCK_DEPTH_MAX = 8
/** Blocks per item. */
export const CHAT_BLOCKS_MAX = 400
/** One answer's serialized `blocks` (R7); over it the item falls back to one paragraph. */
export const CHAT_BLOCKS_JSON_MAX = 32 * KIB
/** Answered pages kept for reuse (`chatPage.ts`'s read cache, an LRU). */
export const CHAT_READ_CACHE_MAX = 8
/** Resolved transcript paths kept. */
export const CHAT_PATH_CACHE_MAX = 200
/** Bumped when the adapter's lexing output changes, so cached blocks are dropped. */
export const CHAT_ADAPTER_VERSION = 1
/** The `chat.changed` window per socket and terminal; equals `PAST_CHANGED_WINDOW_MS` (sensor:
 *  `remoteSession.chatChanged.test.ts`). */
export const CHAT_CHANGED_WINDOW_MS = 250
/** Queued texts on a newest page, the newest ones. */
export const CHAT_QUEUED_MAX = 20
/** How often main compares the viewed terminal's screen for new output (ADR 0007). */
export const CHAT_ACTIVITY_TICK_MS = 1000
/** Quiet this long, the phone's dots stop: five times the largest gap measured in a streamed reply. */
export const CHAT_QUIET_MS = 10_000
/** A `chat.activity` older than this proves nothing on the phone. */
export const CHAT_ACTIVITY_STALE_MS = 5000
/** After a resize the screen is redrawn: changes this long after it are no proof. */
export const CHAT_ACTIVITY_SETTLE_MS = 2000

// ---- targets and bodies ----------------------------------------------------------------------

export const ChatTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('live'), terminalId: TerminalIdSchema }).strict(),
  z.object({ kind: z.literal('past'), id: z.string().regex(CLAUDE_SESSION_ID_PATTERN) }).strict()
])
export type ChatTarget = z.infer<typeof ChatTargetSchema>

export const ChatPageBodySchema = z
  .object({ target: ChatTargetSchema, before: z.string().max(256).optional() })
  .strict()
export type ChatPageBody = z.infer<typeof ChatPageBodySchema>

export const ChatItemBodySchema = z
  .object({ target: ChatTargetSchema, itemId: z.string().max(80) })
  .strict()
export type ChatItemBody = z.infer<typeof ChatItemBodySchema>

// ---- blocks and spans ------------------------------------------------------------------------

export type Span =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; spans: Span[] }
  | { kind: 'emphasis'; spans: Span[] }
  | { kind: 'strike'; spans: Span[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; spans: Span[] }
  | { kind: 'break' }

export type ChatBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; spans: Span[] }
  | { kind: 'paragraph'; spans: Span[] }
  | { kind: 'rule' }
  | { kind: 'list'; ordered: boolean; start: number | null; items: ChatBlock[][] }
  | { kind: 'code'; lang: string | null; text: string; cut: boolean }
  | { kind: 'quote'; blocks: ChatBlock[] }
  | {
      kind: 'table'
      align: ('left' | 'center' | 'right' | null)[]
      header: Span[][]
      rows: Span[][][]
    }

// Depth is built into the schema: level `d` (the outermost is 1) past `CHAT_BLOCK_DEPTH_MAX` is
// `z.never()`, so a deep tree fails at the cap and the parser never recurses past it (I16).
function spanAt(depth: number): z.ZodType<Span> {
  if (depth > CHAT_BLOCK_DEPTH_MAX) return z.never()
  const next = z.array(spanAt(depth + 1)) // built once per level: a branch each would be 4^8
  return z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('text'), text: z.string() }).strict(),
    z.object({ kind: z.literal('strong'), spans: next }).strict(),
    z.object({ kind: z.literal('emphasis'), spans: next }).strict(),
    z.object({ kind: z.literal('strike'), spans: next }).strict(),
    z.object({ kind: z.literal('code'), text: z.string() }).strict(),
    z.object({ kind: z.literal('link'), href: z.string(), spans: next }).strict(),
    z.object({ kind: z.literal('break') }).strict()
  ])
}

export const SpanSchema: z.ZodType<Span> = spanAt(1)
const SpansSchema = z.array(SpanSchema)

function blockAt(depth: number): z.ZodType<ChatBlock> {
  if (depth > CHAT_BLOCK_DEPTH_MAX) return z.never()
  const next = z.array(blockAt(depth + 1)) // built once per level
  return z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('heading'),
        level: z.union([
          z.literal(1),
          z.literal(2),
          z.literal(3),
          z.literal(4),
          z.literal(5),
          z.literal(6)
        ]),
        spans: SpansSchema
      })
      .strict(),
    z.object({ kind: z.literal('paragraph'), spans: SpansSchema }).strict(),
    z.object({ kind: z.literal('rule') }).strict(),
    z
      .object({
        kind: z.literal('list'),
        ordered: z.boolean(),
        start: z.number().int().nullable(),
        items: z.array(next)
      })
      .strict(),
    z
      .object({
        kind: z.literal('code'),
        lang: z.string().nullable(),
        text: z.string(),
        cut: z.boolean()
      })
      .strict(),
    z.object({ kind: z.literal('quote'), blocks: next }).strict(),
    z
      .object({
        kind: z.literal('table'),
        align: z.array(z.enum(['left', 'center', 'right']).nullable()),
        header: z.array(SpansSchema),
        rows: z.array(z.array(SpansSchema))
      })
      .strict()
  ])
}

export const ChatBlockSchema: z.ZodType<ChatBlock> = blockAt(1)
/** Every block in the tree, nested ones included (quote blocks, list item blocks). Depth is capped
 *  at `CHAT_BLOCK_DEPTH_MAX` by the schema, so the recursion is bounded. */
function countBlocks(blocks: readonly ChatBlock[]): number {
  let n = 0
  for (const b of blocks) {
    n += 1
    if (b.kind === 'quote') n += countBlocks(b.blocks)
    else if (b.kind === 'list') for (const item of b.items) n += countBlocks(item)
  }
  return n
}

/** At most `CHAT_BLOCKS_MAX` blocks per item in total (spec Wire), checked in one pass after the
 *  tree parsed; a list of 20000 one-paragraph items fails. */
export const ChatBlocksSchema = z
  .array(ChatBlockSchema)
  .refine((blocks) => countBlocks(blocks) <= CHAT_BLOCKS_MAX, {
    message: `more than ${CHAT_BLOCKS_MAX} blocks`
  })

// ---- items and answers -----------------------------------------------------------------------

const IdSchema = z.string().max(80)

export const ChatItemSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('prompt'),
      id: IdSchema,
      text: z.string(),
      cut: z.boolean()
    })
    .strict(),
  z.object({ kind: z.literal('command'), id: IdSchema, name: z.string() }).strict(),
  z
    .object({
      kind: z.literal('answer'),
      id: IdSchema,
      blocks: ChatBlocksSchema,
      blocksCut: z.boolean(),
      raw: z.string(),
      cut: z.boolean()
    })
    .strict(),
  z
    .object({
      kind: z.literal('tools'),
      id: IdSchema,
      names: z.array(z.string()).max(8),
      more: z.boolean(),
      count: z.number().int().nonnegative()
    })
    .strict(),
  z.object({ kind: z.literal('interrupted'), id: IdSchema }).strict(),
  z.object({ kind: z.literal('apiError'), id: IdSchema }).strict(),
  z.object({ kind: z.literal('compacted'), id: IdSchema }).strict()
])
export type ChatItem = z.infer<typeof ChatItemSchema>

export const ChatPageSchema = z
  .object({
    sessionId: z.string(),
    items: z.array(ChatItemSchema),
    earlier: z.string().nullable(),
    gap: z.boolean(),
    /** The texts claude still holds in its queue, oldest first. Only on a newest page, and absent
     *  when there are none. */
    queued: z.array(z.string()).max(CHAT_QUEUED_MAX).optional()
  })
  .strict()
export type ChatPage = z.infer<typeof ChatPageSchema>

export const ChatItemTextSchema = z.object({ text: z.string() }).strict()
export type ChatItemText = z.infer<typeof ChatItemTextSchema>
