// Invariant I3 of the phone Chat view (spec 2026-12-16 "Invariants"; anti-goal 4, D1, D15, E14):
// pages show the current branch only. For a generated transcript (a random tree, its newest line
// the leaf, compaction boundaries with `logicalParentUuid`, oversize lines) and a small injected
// read budget with `lineMax` ≤ the budget (as in production), following `earlier` page by page:
// the joined pages are a suffix of the leaf's ancestor path (compaction crossed), each id once;
// each followed cursor has a strictly lower offset than the one before; and the joined pages equal
// the whole path unless the last page has `gap: true`. Plus the real three-line compaction shape.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  type ChatItem
} from '../../shared/remote/chat'
import { buildPage, createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import {
  assistantText,
  attachment,
  chain,
  compactBoundary,
  compactSummary,
  linesBackward,
  transcriptOf,
  user,
  uuidOfItemId,
  type Built
} from './test/transcriptBuilder'

const lexer = (src: string): unknown[] => new Lexer().lex(src)

/** The bound on pages followed (spec I3: 10,000). */
const LOOP_BOUND = 10_000
const LINE_MAX = 700

type Kind = 'prompt' | 'answer' | 'attach' | 'compact' | 'big'

const kindOf = (n: number): Kind =>
  n === 0 ? 'big' : n <= 2 ? 'compact' : n <= 5 ? 'attach' : n <= 11 ? 'prompt' : 'answer'

const treeArb = fc.integer({ min: 2, max: 40 }).chain((n) =>
  fc.record({
    kinds: fc.array(fc.integer({ min: 0, max: 19 }).map(kindOf), { minLength: n, maxLength: n }),
    parents: fc.array(fc.nat(), { minLength: n, maxLength: n }),
    readMax: fc.integer({ min: LINE_MAX, max: 4000 })
  })
)

interface Tree {
  lines: Built[]
  /** Item-producing uuids on the leaf's ancestor path, oldest first (oversize lines left out). */
  path: string[]
}

/** One line of a node that is not a compaction. */
function plainLine(kind: Exclude<Kind, 'compact'>, i: number, parent: string | null): Built {
  if (kind === 'prompt') return user(`prompt ${i}`, { parentUuid: parent })
  if (kind === 'answer') return assistantText(`answer ${i}`, { parentUuid: parent })
  if (kind === 'big') return assistantText('b'.repeat(LINE_MAX + 200), { parentUuid: parent })
  return attachment({ parentUuid: parent })
}

/** Lines in file order; node i hangs under node `parents[i] % i`; the last node is the leaf. */
function buildTree(kinds: readonly Kind[], parents: readonly number[]): Tree {
  const lines: Built[] = []
  /** Per node: the uuid its children hang under. */
  const attach: string[] = []
  /** uuid → the step the walk takes, and the uuid an item would carry (null: no item). */
  const step = new Map<string, { next: string | null; item: string | null }>()
  kinds.forEach((raw, i) => {
    const kind: Kind = i === 0 ? 'prompt' : raw
    const parent = i === 0 ? null : (attach[(parents[i] ?? 0) % i] ?? null)
    if (kind === 'compact') {
      const boundary = compactBoundary(parent ?? '')
      const summaryLine = compactSummary({ parentUuid: boundary.uuid })
      lines.push(boundary, summaryLine)
      step.set(boundary.uuid, { next: parent, item: null })
      step.set(summaryLine.uuid, { next: boundary.uuid, item: summaryLine.uuid })
      attach.push(summaryLine.uuid)
      return
    }
    const b = plainLine(kind, i, parent)
    lines.push(b)
    step.set(b.uuid, { next: parent, item: kind === 'prompt' || kind === 'answer' ? b.uuid : null })
    attach.push(b.uuid)
  })
  const path: string[] = []
  let at: string | null = attach[attach.length - 1] ?? null
  while (at !== null) {
    const s = step.get(at)
    if (s === undefined) break
    if (s.item !== null) path.unshift(s.item)
    at = s.next
  }
  return { lines, path }
}

interface Walked {
  joined: string[]
  lastGap: boolean
  offsets: number[]
  size: number
}

async function followPages(text: string, readMax: number, lineMax: number): Promise<Walked> {
  const lexCache = createLexCache()
  const pages: Array<{ ids: string[] }> = []
  const offsets: number[] = []
  let from: number | undefined
  let start: { uuid: string | null } = { uuid: null }
  let lastGap = false
  for (let k = 0; k < LOOP_BOUND; k++) {
    const page = await buildPage(
      linesBackward(text, { lineMax, ...(from === undefined ? {} : { from }) }),
      start,
      {
        readMax,
        pageBytesMax: CHAT_PAGE_BYTES_MAX,
        seams: { lexer, clock: () => 0, lexCache },
        onSkipped: () => undefined,
        onLexFailed: () => undefined
      }
    )
    pages.push({ ids: page.items.map((i: ChatItem) => i.id) })
    lastGap = page.gap
    if (page.earlier === null || page.gap) break
    offsets.push(page.earlier.offset)
    from = page.earlier.offset
    start = { uuid: page.earlier.uuid }
  }
  const joined = pages.reverse().flatMap((p) => p.ids.map(uuidOfItemId))
  return { joined, lastGap, offsets, size: Buffer.byteLength(text, 'utf8') }
}

describe('I3: pages show the current branch only', () => {
  it('joined pages are a suffix of the ancestor path, each once, offsets strictly falling; whole path unless gap', async () => {
    await fc.assert(
      fc.asyncProperty(treeArb, async ({ kinds, parents, readMax }) => {
        const tree = buildTree(kinds, parents)
        const w = await followPages(transcriptOf(tree.lines), readMax, LINE_MAX)
        expect(new Set(w.joined).size).toBe(w.joined.length)
        expect(tree.path.slice(tree.path.length - w.joined.length)).toEqual(w.joined)
        let before = w.size
        for (const offset of w.offsets) {
          expect(offset).toBeLessThan(before)
          before = offset
        }
        expect(
          w.lastGap ? w.joined.length <= tree.path.length : w.joined.length === tree.path.length
        ).toBe(true)
      }),
      { numRuns: 300 }
    )
  })

  it('the real three-line compaction shape reaches an answer from before the boundary', async () => {
    const before = chain(
      (p) => user('before compaction', { parentUuid: p }),
      (p) => assistantText('the answer from before', { parentUuid: p })
    )
    const oldAnswer = before[1] as Built
    const boundary = compactBoundary(oldAnswer.uuid)
    const after = chain(
      () => compactSummary({ parentUuid: boundary.uuid }),
      (p) => user('after compaction', { parentUuid: p }),
      (p) => assistantText('the answer from after', { parentUuid: p })
    )
    const text = transcriptOf([...before, boundary, ...after])
    const page = await buildPage(
      linesBackward(text, { lineMax: CHAT_LINE_MAX }),
      { uuid: null },
      {
        readMax: CHAT_PAGE_READ_MAX,
        pageBytesMax: CHAT_PAGE_BYTES_MAX,
        seams: { lexer, clock: () => 0, lexCache: createLexCache() },
        onSkipped: () => undefined,
        onLexFailed: () => undefined
      }
    )
    expect(page.items.map((i: ChatItem) => i.kind)).toEqual([
      'prompt',
      'answer',
      'compacted',
      'prompt',
      'answer'
    ])
    expect(page.items.map((i: ChatItem) => uuidOfItemId(i.id))).toContain(oldAnswer.uuid)
    expect(page.earlier).toBeNull()
    expect(page.gap).toBe(false)
  })
})
