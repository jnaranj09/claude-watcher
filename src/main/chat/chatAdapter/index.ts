// The transcript adapter (spec 2026-12-16 "Main", `chatAdapter/`; ADR 0003 decision 3,
// `CHAT_ADAPTER_VERSION`): transcript lines, newest first, → one page of `ChatItem`s of the current
// branch. Pure: no file I/O (the reader feeds lines), no wall clock (an injected one), no logging
// (the caller logs `chat_lines_skipped` / `chat_lex_failed` from the callbacks, never a value).
// Every line read also feeds the queue replay (`queue.ts`), on the walk or not.
//
// Walk: start at the newest line with a uuid that is not a sidechain (or at `start.uuid`), then
// follow `walk.ts`'s step. Lines not on the walk are ignored; a line that fails to parse is counted.
// Stops:
// - the conversation's start → `earlier: null`, `gap: false`;
// - a line the walk cannot read (oversize: its uuid is unknown, so the walk cannot tell whether it
//   is on the branch), a parent not in the lines, or no start line within the read budget →
//   `gap: true`;
// - a given `start.uuid` that no line carries before the lines run out → `stale: true` (also
//   `gap: true`; the caller refuses it as `cursor_stale`, never shows it as a page);
// - the read budget (`readMax`) or the page's byte cap → `earlier` = resume point
//   `{ offset, uuid }`: the walk goes on at `uuid`, reading lines that END at or before `offset`
//   (an exclusive end). Each page reads at least one line, so `earlier` always falls.
// Fold rule (D4, E13): a page never ends inside a fold; the partial fold is dropped and `earlier`
// points at its newest line. Exception: a page whose only content is that fold keeps the part it
// read, and `earlier` points at the next line it did not read.
// Lexing (E17) runs only after the items are picked, newest first, under `CHAT_PAGE_LEX_MS` of the
// injected clock; past it an answer goes out as one plain paragraph, uncached.
import {
  CHAT_ADAPTER_VERSION,
  CHAT_LEX_MAX,
  CHAT_PAGE_LEX_MS,
  CHAT_QUEUED_MAX,
  type ChatItem
} from '../../../shared/remote/chat'
import { blocksReserve, cutText, plainBlocks, toBlocks } from './blocks'
import type { LexCache, LexResult } from './lexCache'
import { lineParts, type LineItem } from './items'
import { leavesMain, queueEvent, replayQueue, type QueueEvent } from './queue'
import { parseLine } from './walk'

export { createLexCache, type LexCache } from './lexCache'
export { toBlocks } from './blocks'
export { answerFullText } from './items'

/** One line the reader hands over: complete with its start offset, or oversize (not held). */
export type ChatLine = { offset: number; text: string } | { offset: number; oversize: true }

export interface AdapterSeams {
  lexer: (src: string) => unknown[]
  clock: () => number
  lexCache: LexCache
}

export interface PageOpts {
  readMax: number
  pageBytesMax: number
  seams: AdapterSeams
  onSkipped(n: number): void
  onLexFailed(): void
}

/** A resume point: go on at the line `uuid`, reading lines that end at or before `offset`. */
export interface Earlier {
  offset: number
  uuid: string
}

export interface AdapterPage {
  items: ChatItem[]
  earlier: Earlier | null
  gap: boolean
  /** True only when `start.uuid` was given and no line carried it before the lines ran out (the
   *  cursor names a line not in the file: Task 5's `cursor_stale`). False on a budget stop, an
   *  oversize line before the start, and a found start whose parent is missing (those are pages). */
  stale: boolean
  /** The texts claude still holds in its queue as far as the lines read tell, oldest first. It is
   *  the conversation's queue only on a page read from the newest line. */
  queued: string[]
}

/** Room kept for the page's own fields (`sessionId`, `earlier`, `gap`) around the items. */
const PAGE_ENVELOPE_BYTES = 256

interface Fold {
  /** Per line on the walk, newest line first: the string names of its calls, in order. */
  lines: string[][]
  count: number
  id: string
  /** The newest line's exclusive end and uuid: where a dropped fold resumes. */
  end: number
  uuid: string
}

interface State {
  /** The uuid the walk looks for next; null until the start line is found. */
  want: string | null
  /** True once a line on the walk was found (the start line). */
  started: boolean
  /** Bytes of lines seen this page. */
  consumed: number
  /** The start offset of the line seen last (the exclusive end of the next one); seeded with
   *  `start.from` when given. */
  prevStart: number | null
  /** Picked items, newest first. */
  picked: LineItem[]
  bytes: number
  fold: Fold | null
  skipped: number
  /** Newest first. */
  queueEvents: QueueEvent[]
  /** Texts that may still be given room for in `bytes`; 0 on a page that does not send `queued`. */
  queueRoom: number
}

type Stop = { earlier: Earlier | null; gap: boolean; stale?: boolean }

const jsonBytes = (v: unknown): number => Buffer.byteLength(JSON.stringify(v), 'utf8')

/** Page bytes an item takes; an answer reserves its blocks' room (R7). */
function itemBytes(item: LineItem): number {
  if (item.kind === 'ready') return jsonBytes(item.item) + 1
  const lexText = cutText(item.raw, CHAT_LEX_MAX).text
  const bare = {
    kind: 'answer',
    id: item.id,
    blocks: [],
    blocksCut: false,
    raw: item.raw,
    cut: item.cut
  }
  return jsonBytes(bare) + blocksReserve(lexText) + 1
}

function foldItem(fold: Fold): LineItem {
  const all = [...fold.lines].reverse().flat()
  const unique = [...new Set(all)]
  return {
    kind: 'ready',
    item: {
      kind: 'tools',
      id: fold.id,
      names: unique.slice(0, 8),
      more: unique.length > 8,
      count: fold.count
    }
  }
}

/** Close the open fold onto the page with no byte check (the walk is over). */
function flushFold(st: State): void {
  if (st.fold !== null) st.picked.push(foldItem(st.fold))
  st.fold = null
}

function addCalls(
  st: State,
  calls: { names: string[]; count: number },
  at: { id: string; end: number; uuid: string }
): void {
  st.fold ??= { lines: [], count: 0, ...at }
  st.fold.lines.push(calls.names)
  st.fold.count += calls.count
}

/** Add the closed fold (if any) and the item as one group; false when the page has no room. The
 *  first group of a page always goes in, so a page always makes progress. */
function addGroup(st: State, item: LineItem, max: number): boolean {
  const group = st.fold === null ? [item] : [foldItem(st.fold), item]
  const size = group.reduce((n, i) => n + itemBytes(i), 0)
  if (st.picked.length > 0 && st.bytes + size > max) return false
  st.picked.push(...group)
  st.bytes += size
  st.fold = null
  return true
}

/** The read budget ran out before the line that ends at `end`. */
function budgetStop(st: State, end: number): Stop {
  if (st.want === null) return { earlier: null, gap: true }
  const fold = st.fold
  if (fold !== null && st.picked.length > 0) {
    st.fold = null
    return { earlier: { offset: fold.end, uuid: fold.uuid }, gap: false }
  }
  flushFold(st)
  return { earlier: { offset: end, uuid: st.want }, gap: false }
}

/** One line on the walk: its items, then the step. A Stop ends the page. */
function onWalk(
  st: State,
  parsed: Extract<ReturnType<typeof parseLine>, { ok: true }>,
  at: { offset: number; end: number; uuid: string },
  pageBytesMax: number
): Stop | null {
  const id = `${at.offset}:${at.uuid}`
  const parts = lineParts(parsed.entry, id)
  st.skipped += parts.skipped
  if (parts.calls !== null) {
    const foldId = parts.item === null ? id : `${id}:1` // R8: text and calls on one line
    addCalls(st, parts.calls, { id: foldId, end: at.end, uuid: at.uuid })
  }
  if (parts.item !== null) {
    const fold = st.fold
    if (!addGroup(st, parts.item, pageBytesMax)) {
      const resume = fold ?? { end: at.end, uuid: at.uuid }
      return { earlier: { offset: resume.end, uuid: resume.uuid }, gap: false }
    }
  }
  const step = parsed.step
  if (step.kind === 'parent') {
    st.want = step.uuid
    return null
  }
  flushFold(st)
  return { earlier: null, gap: step.kind === 'broken' }
}

/** A queue event of one line. A queued text goes out on the newest page, so it takes its room in
 *  the page's byte cap: the newest `CHAT_QUEUED_MAX` sendable ones, at most what can be sent. */
function noteQueue(st: State, event: QueueEvent | null): void {
  if (event === null) return
  st.queueEvents.push(event)
  if (event.kind !== 'enqueue' || event.text === null || st.queueRoom === 0) return
  if (!leavesMain(event.text)) return
  st.bytes += jsonBytes(event.text) + 1
  st.queueRoom -= 1
}

function onLine(st: State, line: ChatLine, end: number, pageBytesMax: number): Stop | null {
  if (!('text' in line)) {
    flushFold(st)
    return { earlier: null, gap: true }
  }
  const parsed = parseLine(line.text)
  if (!parsed.ok) {
    st.skipped += 1
    return null
  }
  noteQueue(st, queueEvent(parsed.entry))
  if (st.want === null && (parsed.uuid === null || parsed.sidechain)) return null
  if (parsed.uuid === null || (st.want !== null && parsed.uuid !== st.want)) return null
  st.want = parsed.uuid
  st.started = true
  return onWalk(st, parsed, { offset: line.offset, end, uuid: parsed.uuid }, pageBytesMax)
}

async function walkLines(lines: AsyncIterable<ChatLine>, st: State, opts: PageOpts): Promise<Stop> {
  for await (const line of lines) {
    const end =
      st.prevStart ??
      ('text' in line ? line.offset + Buffer.byteLength(line.text) + 1 : line.offset)
    const size = end - line.offset
    if (st.consumed > 0 && st.consumed + size > opts.readMax) return budgetStop(st, end)
    st.consumed += size
    st.prevStart = line.offset
    const stop = onLine(st, line, end, opts.pageBytesMax)
    if (stop !== null) return stop
  }
  // The lines ran out: with nothing found, an empty conversation; a given start never found, a
  // stale cursor; else a parent not in the file.
  flushFold(st)
  return { earlier: null, gap: st.want !== null, stale: st.want !== null && !st.started }
}

/** The lex cache's key for an answer: a new adapter version never reads an old entry. The page
 *  service reads it too, to tell a page whose answers were all lexed (cacheable) from one the lex
 *  budget left partly plain (`chatPage.ts`). */
export function lexKeyOf(itemId: string): string {
  return `${CHAT_ADAPTER_VERSION}:${itemId}`
}

/** Lex the picked answers, newest first, under the page's lex budget (E17). */
function lexAll(picked: readonly LineItem[], opts: PageOpts): ChatItem[] {
  const { lexer, clock, lexCache } = opts.seams
  let spent = 0
  return picked.map((p): ChatItem => {
    if (p.kind === 'ready') return p.item
    const key = lexKeyOf(p.id)
    let lexed: LexResult | undefined = lexCache.get(key)
    if (lexed === undefined && spent >= CHAT_PAGE_LEX_MS) {
      lexed = { blocks: plainBlocks(cutText(p.raw, CHAT_LEX_MAX).text), blocksCut: true }
    } else if (lexed === undefined) {
      const t0 = clock()
      lexed = toBlocks(p.raw, { lexer }, opts.onLexFailed)
      spent += clock() - t0
      lexCache.set(key, lexed)
    }
    return {
      kind: 'answer',
      id: p.id,
      blocks: lexed.blocks,
      blocksCut: lexed.blocksCut || p.cut,
      raw: p.raw,
      cut: p.cut
    }
  })
}

/** One page of the current branch from `lines` (newest first); `start.uuid` null = the newest line.
 *  `start.from`: the offset the reader started at. Given, the first line's size runs up to it, so
 *  bytes the reader read past that line's end (an unterminated tail it skipped) count against
 *  `readMax` the way the reader counted them. Absent, the first line is taken to end at its
 *  newline. */
export async function buildPage(
  lines: AsyncIterable<ChatLine>,
  start: { uuid: string | null; from?: number },
  opts: PageOpts
): Promise<AdapterPage> {
  const st: State = {
    want: start.uuid,
    started: false,
    consumed: 0,
    prevStart: start.from ?? null,
    picked: [],
    bytes: PAGE_ENVELOPE_BYTES,
    fold: null,
    skipped: 0,
    queueEvents: [],
    queueRoom: start.uuid === null ? CHAT_QUEUED_MAX : 0
  }
  const stop = await walkLines(lines, st, opts)
  if (st.skipped > 0) opts.onSkipped(st.skipped)
  return {
    items: lexAll(st.picked, opts).reverse(),
    earlier: stop.earlier,
    gap: stop.gap,
    stale: stop.stale === true,
    queued: replayQueue(st.queueEvents.reverse())
  }
}
