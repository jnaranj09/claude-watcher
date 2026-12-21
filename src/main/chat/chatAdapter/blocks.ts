// Markdown → `ChatBlock`s (spec 2026-12-16 "Main", ADR 0004 decision 2): the `marked` lexer's token
// tree mapped onto our own types. The lexer comes through a seam (`marked.ts` is the one import of
// `marked`); this file only reads its tokens, narrowing each field where it reads it (no casts).
// - The lexer gets at most `CHAT_LEX_MAX` bytes, cut like `raw` (`cutText`); a fenced code block the
//   cut falls inside says `cut: true`.
// - A lexer throw (`RangeError` on deep nesting) makes the item one paragraph of the cut text.
// - Blocks and spans nest at most `CHAT_BLOCK_DEPTH_MAX` deep; a container that would go deeper is
//   flattened to its raw text. At most `CHAT_BLOCKS_MAX` blocks in the whole tree (nested ones
//   count, as `ChatBlocksSchema` counts them); the rest are dropped with `blocksCut`.
// - Serialized blocks over the item's reserve (R7: at most `CHAT_BLOCKS_JSON_MAX`) fall back to one
//   paragraph of the cut text.
// Raw HTML stays text; a token the mapping does not know becomes a paragraph of its raw text.
// A code block's text has LF line ends: marked turns CRLF and CR into LF before it lexes, so a
// code block's Copy gives LF where the answer had CRLF (message Copy copies `raw`, exact).
import {
  CHAT_BLOCK_DEPTH_MAX,
  CHAT_BLOCKS_JSON_MAX,
  CHAT_BLOCKS_MAX,
  CHAT_LEX_MAX,
  type ChatBlock,
  type Span
} from '../../../shared/remote/chat'
import type { LexResult } from './lexCache'

/** UTF-8 bytes of one code point (a lone surrogate counts 3, as `Buffer.byteLength` does). */
const utf8Width = (cp: number): number => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4)

/** The text cut at `max` UTF-8 bytes: at the last line break within the cap (kept), or, with no
 *  line break there, at the cap on a code point boundary. Never splits a code point (D24, I18). */
export function cutText(text: string, max: number): { text: string; cut: boolean } {
  if (Buffer.byteLength(text, 'utf8') <= max) return { text, cut: false }
  let bytes = 0
  let at = 0
  let lastBreak = -1
  while (at < text.length) {
    const cp = text.codePointAt(at) ?? 0
    const width = utf8Width(cp)
    if (bytes + width > max) break
    bytes += width
    if (cp === 0x0a) lastBreak = at
    at += cp > 0xffff ? 2 : 1
  }
  return { text: text.slice(0, lastBreak >= 0 ? lastBreak + 1 : at), cut: true }
}

/** Bytes an answer reserves for its blocks on a page (R7): lexing never outgrows it. R7 wrote
 *  `4 × bytes + 64`; that is too tight for a short formatted answer (`**s**` serializes to 86
 *  bytes, and the mapping tests want its real blocks), so the factor and floor here are larger. */
const RESERVE_PER_BYTE = 16
const RESERVE_FLOOR = 512
export function blocksReserve(lexText: string): number {
  const want = RESERVE_PER_BYTE * Buffer.byteLength(lexText, 'utf8') + RESERVE_FLOOR
  return Math.min(CHAT_BLOCKS_JSON_MAX, want)
}

type Token = Record<string, unknown>

const isToken = (v: unknown): v is Token => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (t: Token, key: string): string => {
  const v = t[key]
  return typeof v === 'string' ? v : ''
}
const list = (t: Token, key = 'tokens'): unknown[] => {
  const v = t[key]
  return Array.isArray(v) ? v : []
}

const text = (value: string): Span => ({ kind: 'text', text: value })
const paragraph = (spans: Span[]): ChatBlock => ({ kind: 'paragraph', spans })
const rawParagraph = (t: Token): ChatBlock[] => {
  const raw = str(t, 'raw')
  return raw === '' ? [] : [paragraph([text(raw)])]
}

// ---- spans ---------------------------------------------------------------------------------------

/** Adjacent text spans joined into one (`a\*b` reads as one text, not three). */
function mergeText(spans: Span[]): Span[] {
  const out: Span[] = []
  for (const s of spans) {
    const last = out[out.length - 1]
    if (s.kind === 'text' && last?.kind === 'text') out[out.length - 1] = text(last.text + s.text)
    else out.push(s)
  }
  return out
}

/** Spans of `tokens`, each at nesting `depth` (the outermost is 1). */
function spansOf(tokens: readonly unknown[], depth: number): Span[] {
  const out: Span[] = []
  for (const t of tokens) if (isToken(t)) out.push(...spanOf(t, depth))
  return mergeText(out)
}

/** A span that holds spans: past the depth cap, its raw text instead. */
function containerSpan(t: Token, depth: number): Span[] {
  if (depth + 1 > CHAT_BLOCK_DEPTH_MAX) return [text(str(t, 'raw'))]
  const inner = spansOf(list(t), depth + 1)
  if (t.type === 'link') return [{ kind: 'link', href: str(t, 'href'), spans: inner }]
  const kind = t.type === 'strong' ? 'strong' : t.type === 'em' ? 'emphasis' : 'strike'
  return [{ kind, spans: inner }]
}

type SpanMaker = (t: Token, depth: number) => Span[]

const SPAN_MAKERS: Record<string, SpanMaker> = {
  text: (t, depth) => (Array.isArray(t.tokens) ? spansOf(t.tokens, depth) : [text(str(t, 'text'))]),
  escape: (t) => [text(str(t, 'text'))],
  html: (t) => [text(str(t, 'text'))], // raw HTML stays text: the tag reads as written
  codespan: (t) => [{ kind: 'code', text: str(t, 'text') }],
  br: () => [{ kind: 'break' }],
  strong: containerSpan,
  em: containerSpan,
  del: containerSpan,
  link: containerSpan,
  checkbox: (t) => [text(t.checked === true ? '[x] ' : '[ ] ')]
}

function spanOf(t: Token, depth: number): Span[] {
  const make = typeof t.type === 'string' ? SPAN_MAKERS[t.type] : undefined
  return make === undefined ? [text(str(t, 'raw'))] : make(t, depth)
}

// ---- blocks --------------------------------------------------------------------------------------

/** A fenced block's raw text read as lines: its body, and whether a closing fence ends it. The body
 *  is taken from `raw`, not from marked's `text`, because Copy must be exact (I1) and marked's
 *  `text` of a body that is one empty line is `\n`, not the empty line as written. */
function fencedBody(raw: string, indent: number, fence: string): { body: string; closed: boolean } {
  const lines = raw.split('\n').slice(1)
  let end = lines.length
  while (end > 0 && (lines[end - 1] ?? '').trim() === '') end -= 1
  const last = (lines[end - 1] ?? '').trim()
  const closed = end > 0 && last.length >= fence.length && [...last].every((c) => c === fence[0])
  // Closed: the body ends before the closing fence. Open (only at the lex cut): everything after
  // the opening line, less the line break the cut kept.
  const bodyLines = closed
    ? lines.slice(0, end - 1)
    : lines.slice(0, raw.endsWith('\n') ? -1 : undefined)
  const dedent = new RegExp(`^ {0,${indent}}`)
  return { body: bodyLines.map((l) => l.replace(dedent, '')).join('\n'), closed }
}

function codeBlock(t: Token, lexCut: boolean): ChatBlock {
  const lang = str(t, 'lang')
  const raw = str(t, 'raw')
  const open = /^( {0,3})(`{3,}|~{3,})/.exec(raw)
  const indent = open?.[1]
  const fence = open?.[2]
  const head = { kind: 'code', lang: lang === '' ? null : lang } as const
  if (t.codeBlockStyle === 'indented' || indent === undefined || fence === undefined) {
    return { ...head, text: str(t, 'text'), cut: false }
  }
  const { body, closed } = fencedBody(raw, indent.length, fence)
  return { ...head, text: body, cut: lexCut && !closed }
}

const ALIGNS = ['left', 'center', 'right'] as const
type Align = (typeof ALIGNS)[number] | null
const alignOf = (v: unknown): Align => ALIGNS.find((a) => a === v) ?? null

function tableBlock(t: Token): ChatBlock {
  const cell = (c: unknown): Span[] => (isToken(c) ? spansOf(list(c), 1) : [])
  return {
    kind: 'table',
    align: list(t, 'align').map(alignOf),
    header: list(t, 'header').map(cell),
    rows: list(t, 'rows').map((row) => (Array.isArray(row) ? row.map(cell) : []))
  }
}

/** A list item's blocks; a task item's checkbox leads its first paragraph. */
function itemBlocks(item: unknown, depth: number, lexCut: boolean): ChatBlock[] {
  if (!isToken(item)) return []
  const tokens = list(item)
  const box = tokens.find((t) => isToken(t) && t.type === 'checkbox')
  const blocks = blocksOf(
    tokens.filter((t) => t !== box),
    depth,
    lexCut
  )
  if (!isToken(box)) return blocks
  const mark = text(box.checked === true ? '[x] ' : '[ ] ')
  const first = blocks[0]
  if (first?.kind === 'paragraph')
    return [paragraph(mergeText([mark, ...first.spans])), ...blocks.slice(1)]
  return [paragraph([mark]), ...blocks]
}

function listBlock(t: Token, depth: number, lexCut: boolean): ChatBlock {
  const ordered = t.ordered === true
  return {
    kind: 'list',
    ordered,
    start: ordered && typeof t.start === 'number' && Number.isInteger(t.start) ? t.start : null,
    items: list(t, 'items').map((item) => itemBlocks(item, depth + 1, lexCut))
  }
}

function headingLevel(v: unknown): 1 | 2 | 3 | 4 | 5 | 6 {
  const levels = [1, 2, 3, 4, 5, 6] as const
  return levels.find((l) => l === v) ?? 6
}

/** A block that holds blocks (quote, list): past the depth cap, a paragraph of its raw text. */
function containerBlock(t: Token, depth: number, lexCut: boolean): ChatBlock[] {
  if (depth + 1 > CHAT_BLOCK_DEPTH_MAX) return rawParagraph(t)
  if (t.type === 'list') return [listBlock(t, depth, lexCut)]
  return [{ kind: 'quote', blocks: blocksOf(list(t), depth + 1, lexCut) }]
}

type BlockMaker = (t: Token, depth: number, lexCut: boolean) => ChatBlock[]

const BLOCK_MAKERS: Record<string, BlockMaker> = {
  space: () => [],
  def: () => [], // a link reference definition draws nothing
  paragraph: (t) => [paragraph(spansOf(list(t), 1))],
  // a tight list item's text
  text: (t) => [paragraph(Array.isArray(t.tokens) ? spansOf(t.tokens, 1) : [text(str(t, 'text'))])],
  heading: (t) => [{ kind: 'heading', level: headingLevel(t.depth), spans: spansOf(list(t), 1) }],
  hr: () => [{ kind: 'rule' }],
  code: (t, _depth, lexCut) => [codeBlock(t, lexCut)],
  table: (t) => [tableBlock(t)],
  blockquote: containerBlock,
  list: containerBlock
}

/** `html` (raw HTML stays text) and any token the mapping does not know: its raw text. */
function blockOf(t: Token, depth: number, lexCut: boolean): ChatBlock[] {
  const make = typeof t.type === 'string' ? BLOCK_MAKERS[t.type] : undefined
  return make === undefined ? rawParagraph(t) : make(t, depth, lexCut)
}

/** Blocks of `tokens`, each at nesting `depth` (the outermost is 1). */
function blocksOf(tokens: readonly unknown[], depth: number, lexCut: boolean): ChatBlock[] {
  const out: ChatBlock[] = []
  for (const t of tokens) if (isToken(t)) out.push(...blockOf(t, depth, lexCut))
  return out
}

// ---- caps ----------------------------------------------------------------------------------------

/** The first `budget.left` blocks of the tree in document order, nested ones counted; sets
 *  `budget.cut` when any was dropped. */
function limitBlocks(
  blocks: readonly ChatBlock[],
  budget: { left: number; cut: boolean }
): ChatBlock[] {
  const out: ChatBlock[] = []
  for (const b of blocks) {
    if (budget.left <= 0) {
      budget.cut = true
      break
    }
    budget.left -= 1
    if (b.kind === 'quote') out.push({ kind: 'quote', blocks: limitBlocks(b.blocks, budget) })
    else if (b.kind === 'list') out.push({ ...b, items: limitItems(b.items, budget) })
    else out.push(b)
  }
  return out
}

function limitItems(
  items: readonly ChatBlock[][],
  budget: { left: number; cut: boolean }
): ChatBlock[][] {
  const out: ChatBlock[][] = []
  for (const item of items) {
    if (budget.left <= 0 && item.length > 0) {
      budget.cut = true
      break
    }
    out.push(limitBlocks(item, budget))
  }
  return out
}

const jsonBytes = (v: unknown): number => Buffer.byteLength(JSON.stringify(v), 'utf8')

/** The plain fallback: one paragraph of the cut text, or nothing when even that is over `cap`. */
export function plainBlocks(lexText: string, cap = blocksReserve(lexText)): ChatBlock[] {
  const plain = [paragraph([text(lexText)])]
  return jsonBytes(plain) <= cap ? plain : []
}

/** Lex one answer's markdown into blocks (cut to `CHAT_LEX_MAX` first). Never throws. */
export function toBlocks(
  markdown: string,
  seams: { lexer: (src: string) => unknown[] },
  onLexFailed: () => void = () => undefined
): LexResult {
  const lex = cutText(markdown, CHAT_LEX_MAX)
  const cap = blocksReserve(lex.text)
  let mapped: ChatBlock[]
  try {
    mapped = blocksOf(seams.lexer(lex.text), 1, lex.cut)
  } catch {
    onLexFailed() // the item is still shown, as plain text (E20)
    return { blocks: plainBlocks(lex.text, cap), blocksCut: lex.cut }
  }
  const budget = { left: CHAT_BLOCKS_MAX, cut: false }
  const blocks = limitBlocks(mapped, budget)
  if (jsonBytes(blocks) > cap) return { blocks: plainBlocks(lex.text, cap), blocksCut: true }
  return { blocks, blocksCut: lex.cut || budget.cut }
}
