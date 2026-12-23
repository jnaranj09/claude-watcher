// `chat.page` and `chat.item` (spec 2026-12-16 "Main", `chatPage.ts`, "Cursor", M4; I7, I10).
// The target resolves through `chatSource` (real path re-checked on every call); the reader feeds
// the pure adapter; this file owns the cursor and item-id grammar and two caches.
//
// Cursor `v1.<sessionId>.<offset>.<uuid>`: go on at the line `uuid`, reading lines that end at or
// before byte `offset` (the adapter's `earlier`). Offset: 1–16 digits and a safe integer.
// Malformed → `invalid_request`; another session, an offset past the file's size, or a uuid the
// walk never finds → `cursor_stale`. Item id `<offset>:<uuid>` (optionally `:1`, a fold on a line
// that also holds text, R8), the same offset grammar: no line STARTS at that offset carrying that
// uuid → `item_stale`; not an answer → `invalid_request`; over `CHAT_COPY_MAX` → `too_large`.
//
// Read budget: the reader may read `CHAT_PAGE_READ_MAX` bytes; the adapter gets that minus
// `CHAT_LINE_MAX` and `CHAT_CHUNK_BYTES`, and is told where the reader started (`from`), so it charges
// every byte from there down to each line's start, an unterminated tail included, as the reader
// does. To hand over the next line the reader needs at most what the adapter already accepted, plus
// one line and its newline, rounded up to whole chunks: within the reader's budget, because that
// budget is a whole number of chunks. So the adapter stops on its own budget (a non-null `earlier`)
// before the reader runs dry, on every cursor page and on every newest page whose unterminated tail
// plus newest line fit in the adapter's budget. Accepted residual: a tail of several MiB still being
// written can leave the newest page with `gap: true, earlier: null` (or no lines at all).
//
// Caches: the read cache (LRU `CHAT_READ_CACHE_MAX`, keyed by path, size, mtime and cursor)
// answers a repeated pull without reading; a page the lex budget left partly plain is not cached,
// so the next pull lexes it. The found-path cache lives in `chatSource`; the lex cache is injected.
//
// Logs: `[claude-watcher][chat] code=<code>` with the session id at most; never text, a path, a
// cursor or an error message.
import {
  CHAT_CHUNK_BYTES,
  CHAT_COPY_MAX,
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  CHAT_READ_CACHE_MAX,
  type ChatItemText,
  type ChatPage,
  type ChatTarget
} from '../../shared/remote/chat'
import type { RemoteErrorCode } from '../../shared/remote/protocol'
import { CLAUDE_SESSION_ID_PATTERN } from '../../shared/schemas/pastSession'
import { answerFullText, buildPage, lexKeyOf, type AdapterPage, type LexCache } from './chatAdapter'
import { readBackward, type ChatFs } from './chatReader'
import { chatLogLine, type ChatSource } from './chatSource'
import { createLru } from './lru'

export type ChatRefusal = {
  ok: false
  status: 400 | 404 | 409 | 413 | 500
  code: Extract<
    RemoteErrorCode,
    | 'invalid_request'
    | 'session_not_found'
    | 'transcript_missing'
    | 'cursor_stale'
    | 'item_stale'
    | 'too_large'
    | 'internal'
  >
}
export type ChatPageOutcome = { ok: true; body: ChatPage } | ChatRefusal
export type ChatItemOutcome = { ok: true; body: ChatItemText } | ChatRefusal

export interface ChatServiceDeps {
  source: ChatSource
  fs: ChatFs
  lexer: (src: string) => unknown[]
  clock: () => number
  lexCache: LexCache
  log(line: string): void
  readCacheMax?: number
  /** The reader's limits; the caps by default (a test passes small ones). */
  limits?: ReadLimits
}

export interface ReadLimits {
  chunk: number
  lineMax: number
  readMax: number
}

const CAPS: ReadLimits = {
  chunk: CHAT_CHUNK_BYTES,
  lineMax: CHAT_LINE_MAX,
  readMax: CHAT_PAGE_READ_MAX
}

export interface ChatService {
  stats(): { readCache: number; pathCache: number; lexCache: number }
  page(target: ChatTarget, before?: string): Promise<ChatPageOutcome>
  item(target: ChatTarget, itemId: string): Promise<ChatItemOutcome>
}

const INVALID: ChatRefusal = { ok: false, status: 400, code: 'invalid_request' }
const CURSOR_STALE: ChatRefusal = { ok: false, status: 409, code: 'cursor_stale' }
const ITEM_STALE: ChatRefusal = { ok: false, status: 409, code: 'item_stale' }
const TOO_LARGE: ChatRefusal = { ok: false, status: 413, code: 'too_large' }
const MISSING: ChatRefusal = { ok: false, status: 409, code: 'transcript_missing' }
const INTERNAL: ChatRefusal = { ok: false, status: 500, code: 'internal' }

/** The adapter's read budget: the reader's, less the most one line and one chunk can overrun. */
const adapterReadMax = (l: ReadLimits): number => l.readMax - l.lineMax - l.chunk

const OFFSET = /^[0-9]{1,16}$/

function parseOffset(s: string): number | null {
  if (!OFFSET.test(s)) return null
  const n = Number(s)
  return Number.isSafeInteger(n) ? n : null
}

interface Cursor {
  sessionId: string
  offset: number
  uuid: string
}

function parseCursor(s: string): Cursor | 'invalid' {
  const parts = s.split('.')
  if (parts.length !== 4) return 'invalid'
  const [version, sessionId = '', offsetText = '', uuid = ''] = parts
  const offset = parseOffset(offsetText)
  if (version !== 'v1' || offset === null) return 'invalid'
  if (!CLAUDE_SESSION_ID_PATTERN.test(sessionId) || !CLAUDE_SESSION_ID_PATTERN.test(uuid)) {
    return 'invalid'
  }
  return { sessionId, offset, uuid }
}

const cursorOf = (sessionId: string, at: { offset: number; uuid: string }): string =>
  `v1.${sessionId}.${at.offset}.${at.uuid}`

const bodyOf = (sessionId: string, page: AdapterPage, newest: boolean): ChatPage => ({
  sessionId,
  items: page.items,
  earlier: page.earlier === null ? null : cursorOf(sessionId, page.earlier),
  gap: page.gap,
  ...(newest && page.queued.length > 0 ? { queued: page.queued } : {})
})

/** A live session with no transcript yet: an empty page; a cursor names nothing there. */
const emptyPage = (sessionId: string, cursor: Cursor | null): ChatPageOutcome =>
  cursor === null
    ? { ok: true, body: { sessionId, items: [], earlier: null, gap: false } }
    : CURSOR_STALE

const ITEM_ID = /^([0-9]{1,16}):([^:]+)(:1)?$/

function parseItemId(s: string): { offset: number; uuid: string; fold: boolean } | null {
  const m = ITEM_ID.exec(s)
  if (m === null) return null
  const offset = parseOffset(m[1] ?? '')
  const uuid = m[2] ?? ''
  if (offset === null || !CLAUDE_SESSION_ID_PATTERN.test(uuid)) return null
  return { offset, uuid, fold: m[3] !== undefined }
}

const isEnoent = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'ENOENT'

/** The uuid a line names, or null (not JSON, no string uuid). */
function uuidOfLine(line: string): string | null {
  try {
    const v: unknown = JSON.parse(line)
    if (typeof v !== 'object' || v === null || !('uuid' in v)) return null
    return typeof v.uuid === 'string' ? v.uuid : null
  } catch {
    return null // not JSON: no line with that uuid starts here
  }
}

/** The line that starts at `offset` (it must follow a newline or open the file), at most
 *  `lineMax` bytes; `stale` when no complete line starts there, `oversize` past the cap. */
async function readLineAt(
  fs: ChatFs,
  at: { path: string; offset: number; size: number },
  limits: ReadLimits
): Promise<{ text: string } | 'stale' | 'oversize'> {
  const { path, offset, size } = at
  if (offset >= size) return 'stale'
  if (offset > 0 && (await fs.read(path, offset - 1, 1))[0] !== 0x0a) return 'stale'
  const pieces: Buffer[] = []
  let pos = offset
  while (pos < size && pos - offset <= limits.lineMax) {
    const buf = await fs.read(path, pos, Math.min(limits.chunk, size - pos))
    if (buf.length === 0) return 'stale'
    const nl = buf.indexOf(0x0a)
    if (nl >= 0 && pos - offset + nl <= limits.lineMax) {
      pieces.push(buf.subarray(0, nl))
      return { text: Buffer.concat(pieces).toString('utf8') }
    }
    pieces.push(buf)
    pos += buf.length
  }
  return pos - offset > limits.lineMax ? 'oversize' : 'stale'
}

export function createChatService(deps: ChatServiceDeps): ChatService {
  const { source, fs, log } = deps
  const reads = createLru<string, ChatPage>(deps.readCacheMax ?? CHAT_READ_CACHE_MAX)
  const limits = deps.limits ?? CAPS

  /** A read failure: ENOENT drops the cached path and answers no file; else `internal`. */
  function readFailed(e: unknown, sessionId: string): ChatRefusal {
    if (isEnoent(e)) {
      source.forget(sessionId)
      return MISSING
    }
    log(chatLogLine('chat_read_failed', sessionId))
    return INTERNAL
  }

  async function walk(
    path: string,
    sessionId: string,
    start: { offset: number; uuid: string | null }
  ): Promise<AdapterPage> {
    let lexFailed = 0
    const lines = readBackward(fs, path, start.offset, limits)
    const page = await buildPage(
      lines,
      { uuid: start.uuid, from: start.offset },
      {
        readMax: adapterReadMax(limits),
        pageBytesMax: CHAT_PAGE_BYTES_MAX,
        seams: { lexer: deps.lexer, clock: deps.clock, lexCache: deps.lexCache },
        onSkipped: (n) => log(`${chatLogLine('chat_lines_skipped', sessionId)} count=${n}`),
        onLexFailed: () => {
          lexFailed += 1
        }
      }
    )
    if (lexFailed > 0) log(`${chatLogLine('chat_lex_failed', sessionId)} count=${lexFailed}`)
    return page
  }

  /** True when every answer on the page was lexed (none left plain by the lex budget). */
  const fullyLexed = (body: ChatPage): boolean =>
    body.items.every((i) => i.kind !== 'answer' || deps.lexCache.get(lexKeyOf(i.id)) !== undefined)

  async function readPage(
    path: string,
    sessionId: string,
    cursor: Cursor | null,
    before: string
  ): Promise<ChatPageOutcome> {
    const size = await fs.size(path)
    const mtime = await fs.mtimeMs(path)
    if (cursor !== null && cursor.offset > size) return CURSOR_STALE
    const key = `${path}\u0000${size}\u0000${mtime}\u0000${before}`
    const hit = reads.get(key)
    if (hit !== undefined) return { ok: true, body: hit }
    const page = await walk(path, sessionId, cursor ?? { offset: size, uuid: null })
    if (page.stale) return CURSOR_STALE
    const body = bodyOf(sessionId, page, cursor === null)
    if (fullyLexed(body)) reads.set(key, body)
    return { ok: true, body }
  }

  async function readItem(
    path: string,
    id: { offset: number; uuid: string; fold: boolean }
  ): Promise<ChatItemOutcome> {
    const size = await fs.size(path)
    const line = await readLineAt(fs, { path, offset: id.offset, size }, limits)
    if (line === 'stale') return ITEM_STALE
    if (line === 'oversize') return TOO_LARGE
    if (uuidOfLine(line.text) !== id.uuid) return ITEM_STALE
    const text = id.fold ? null : answerFullText(line.text)
    if (text === null) return INVALID
    return Buffer.byteLength(text, 'utf8') > CHAT_COPY_MAX
      ? TOO_LARGE
      : { ok: true, body: { text } }
  }

  return {
    stats: () => ({
      readCache: reads.size(),
      pathCache: source.size(),
      lexCache: deps.lexCache.size()
    }),
    page: async (target, before) => {
      const cursor = before === undefined ? null : parseCursor(before)
      if (cursor === 'invalid') return INVALID
      const r = source.resolve(target)
      if (!r.ok) return r
      if (cursor !== null && cursor.sessionId !== r.sessionId) return CURSOR_STALE
      if ('empty' in r) return emptyPage(r.sessionId, cursor)
      try {
        return await readPage(r.path, r.sessionId, cursor, before ?? '')
      } catch (e) {
        return readFailed(e, r.sessionId)
      }
    },
    item: async (target, itemId) => {
      const id = parseItemId(itemId)
      if (id === null) return INVALID
      const r = source.resolve(target)
      if (!r.ok) return r
      if ('empty' in r) return ITEM_STALE
      try {
        return await readItem(r.path, id)
      } catch (e) {
        return readFailed(e, r.sessionId)
      }
    }
  }
}
