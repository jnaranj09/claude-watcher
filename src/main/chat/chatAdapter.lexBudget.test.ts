// Invariant I17 of the phone Chat view (spec 2026-12-16 "Invariants"; D28, E10, E17, G2, G3, G7):
// lexer work is bounded, with NO wall-clock assertion. An injected lexer counts its calls and the
// bytes it gets; an injected clock moves a fixed amount on every read. (a) the lexer never gets more
// than `CHAT_LEX_MAX` bytes; (b) only items that go into the page are lexed; (c) once the page's
// clock passes `CHAT_PAGE_LEX_MS`, the remaining answers are one plain paragraph with
// `blocksCut: true`; (d) a page that stayed under the budget leaves nothing to lex for a second page
// of the same items; (f) an answer left plain by the budget is lexed on the next page (fresh clock)
// and comes back with real blocks; (e) the lex cache never holds more than `CHAT_LEX_CACHE_MAX`
// across 10 targets of 600 answers; (g, Task 5) the read cache never holds more than 8 entries and
// the found-path cache more than 200 across 300 targets.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, expect, it } from 'vitest'
import {
  CHAT_LEX_CACHE_MAX,
  CHAT_LEX_MAX,
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_LEX_MS,
  CHAT_PAGE_READ_MAX,
  CHAT_PATH_CACHE_MAX,
  CHAT_READ_CACHE_MAX,
  type ChatItem
} from '../../shared/remote/chat'
import type { TranscriptLocation } from '../pty/claudeTranscript'
import { buildPage, createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import { createChatService } from './chatPage'
import { createChatSource } from './chatSource'
import {
  assistantText,
  chain,
  linesBackward,
  memoryFs,
  nextUuid,
  steppingClock,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

type Answer = Extract<ChatItem, { kind: 'answer' }>
type LexCache = ReturnType<typeof createLexCache>

/** The real lexer behind a counter: every call and the UTF-8 bytes it got. */
function countingLexer(): { lex: (src: string) => unknown[]; sizes: number[]; srcs: string[] } {
  const sizes: number[] = []
  const srcs: string[] = []
  return {
    sizes,
    srcs,
    lex: (src) => {
      sizes.push(Buffer.byteLength(src, 'utf8'))
      srcs.push(src)
      return new Lexer().lex(src)
    }
  }
}

async function page(
  lines: readonly Built[],
  seams: { lexer: (src: string) => unknown[]; clock: () => number; lexCache: LexCache },
  pageBytesMax = CHAT_PAGE_BYTES_MAX
): Promise<ChatItem[]> {
  const out = await buildPage(
    linesBackward(transcriptOf(lines), { lineMax: CHAT_LINE_MAX }),
    { uuid: null },
    {
      readMax: CHAT_PAGE_READ_MAX,
      pageBytesMax,
      seams,
      onSkipped: () => undefined,
      onLexFailed: () => undefined
    }
  )
  return out.items
}

const answers = (items: readonly ChatItem[]): Answer[] =>
  items.filter((i): i is Answer => i.kind === 'answer')

/** `user`, then `n` answers each opening with its own heading `# T<i>`. */
function headed(n: number, body = 'body text', sessionId?: string): Built[] {
  return chain(
    (p) => user('go', { parentUuid: p, ...(sessionId === undefined ? {} : { sessionId }) }),
    ...Array.from(
      { length: n },
      (_, i) => (p: string | null) =>
        assistantText(`# T${i}\n\n${body}`, {
          parentUuid: p,
          ...(sessionId === undefined ? {} : { sessionId })
        })
    )
  )
}

const isLexed = (a: Answer): boolean => a.blocks[0]?.kind === 'heading'
const isPlain = (a: Answer): boolean =>
  a.blocksCut &&
  JSON.stringify(a.blocks) ===
    JSON.stringify([{ kind: 'paragraph', spans: [{ kind: 'text', text: a.raw }] }])

describe('I17: lexer work is bounded (no wall clock)', () => {
  it.each([
    ['exactly the cap', CHAT_LEX_MAX],
    ['the cap + 1', CHAT_LEX_MAX + 1],
    ['40 KiB', 40 * 1024]
  ])('(a) an answer of %s gives the lexer at most CHAT_LEX_MAX bytes', async (_n, bytes) => {
    const lexer = countingLexer()
    const text = '漢'.repeat(Math.floor(bytes / 3)) + 'a'.repeat(bytes % 3)
    await page(
      chain(
        (p) => user('go', { parentUuid: p }),
        (p) => assistantText(text, { parentUuid: p })
      ),
      { lexer: lexer.lex, clock: () => 0, lexCache: createLexCache() }
    )
    expect(lexer.sizes.length).toBeGreaterThan(0)
    expect(Math.max(...lexer.sizes)).toBeLessThanOrEqual(CHAT_LEX_MAX)
  })

  it('(b) only the answers that go into the page are lexed', async () => {
    const lexer = countingLexer()
    const items = await page(
      headed(30, 'p'.repeat(3000)),
      { lexer: lexer.lex, clock: () => 0, lexCache: createLexCache() },
      40_000
    )
    const inPage = new Set(answers(items).map((a) => a.raw.split('\n')[0]))
    expect(inPage.size).toBeGreaterThan(0)
    expect(inPage.size).toBeLessThan(30)
    expect(lexer.srcs.length).toBeLessThanOrEqual(inPage.size)
    for (const src of lexer.srcs) expect(inPage.has(src.split('\n')[0])).toBe(true)
  })

  it('(c) past CHAT_PAGE_LEX_MS the remaining (older) answers are one plain paragraph, blocksCut', async () => {
    const lexer = countingLexer()
    const clock = steppingClock(CHAT_PAGE_LEX_MS / 3)
    const list = answers(
      await page(headed(10), { lexer: lexer.lex, clock: clock.now, lexCache: createLexCache() })
    )
    const lexed = list.filter(isLexed)
    const plain = list.filter(isPlain)
    expect(lexed.length).toBeGreaterThan(0)
    expect(plain.length).toBeGreaterThan(0)
    expect(lexed.length + plain.length).toBe(list.length)
    expect(lexer.srcs.length).toBe(lexed.length)
    // Lexing goes newest first: every plain answer is older than every lexed one.
    const lastPlain = Math.max(...plain.map((a) => list.indexOf(a)))
    const firstLexed = Math.min(...lexed.map((a) => list.indexOf(a)))
    expect(lastPlain).toBeLessThan(firstLexed)
  })

  it('(d) a first page under the budget leaves a second page of the same items 0 lexer calls', async () => {
    const lexer = countingLexer()
    const lexCache = createLexCache()
    const lines = headed(10)
    await page(lines, { lexer: lexer.lex, clock: () => 0, lexCache })
    const after = lexer.srcs.length
    expect(after).toBe(10)
    await page(lines, { lexer: lexer.lex, clock: () => 0, lexCache })
    expect(lexer.srcs.length).toBe(after)
  })

  it('(f) an answer left plain by the budget on page 1 is lexed on page 2 (fresh clock), with real blocks', async () => {
    const lexer = countingLexer()
    const lexCache = createLexCache()
    const lines = headed(10)
    const first = answers(
      await page(lines, {
        lexer: lexer.lex,
        clock: steppingClock(CHAT_PAGE_LEX_MS / 3).now,
        lexCache
      })
    )
    expect(first.some(isPlain)).toBe(true)
    const second = answers(
      await page(lines, { lexer: lexer.lex, clock: steppingClock(0).now, lexCache })
    )
    expect(second).toHaveLength(10)
    expect(second.every(isLexed)).toBe(true)
    expect(second.every((a) => !a.blocksCut)).toBe(true)
  })

  it('(e) the lex cache never holds more than CHAT_LEX_CACHE_MAX across 10 targets of 600 answers', async () => {
    const lexCache = createLexCache()
    const lexer = countingLexer()
    for (let t = 0; t < 10; t++) {
      await page(headed(600, 'x', nextUuid()), { lexer: lexer.lex, clock: () => 0, lexCache })
      expect(lexCache.size()).toBeLessThanOrEqual(CHAT_LEX_CACHE_MAX)
    }
    expect(lexer.srcs.length).toBe(6000)
    expect(lexCache.size()).toBeGreaterThan(0)
  })

  it('(g) the read cache holds at most 8 entries and the found-path cache at most 200 across 300 targets', async () => {
    const ids = Array.from({ length: 300 }, () => nextUuid())
    const pathOf = (id: string): string => `/cfg/projects/p/${id}.jsonl`
    const files = new Map(
      ids.map((id) => [pathOf(id), Buffer.from(transcriptOf(headed(2, 'x', id)), 'utf8')])
    )
    const source = createChatSource({
      projectsDir: '/cfg/projects',
      realpath: (p: string) => p,
      locate: (id: string): TranscriptLocation =>
        files.has(pathOf(id)) ? { kind: 'found', path: pathOf(id) } : { kind: 'missing' },
      hub: { sessionIdForTerminal: () => null, transcriptGrown: () => false },
      past: { has: (id: string) => ids.includes(id) },
      log: () => undefined
    })
    const service = createChatService({
      source,
      fs: memoryFs(files),
      lexer: (src: string) => new Lexer().lex(src),
      clock: () => 0,
      lexCache: createLexCache(),
      log: () => undefined
    })
    for (const id of ids) {
      expect(await service.page({ kind: 'past', id })).toMatchObject({ ok: true })
      const stats = service.stats()
      expect(stats.readCache).toBeLessThanOrEqual(CHAT_READ_CACHE_MAX)
      expect(stats.pathCache).toBeLessThanOrEqual(CHAT_PATH_CACHE_MAX)
    }
    // 300 distinct targets fill both caches to their caps (a cache that holds nothing passes neither).
    expect(service.stats().pathCache).toBe(CHAT_PATH_CACHE_MAX)
    expect(service.stats().readCache).toBe(CHAT_READ_CACHE_MAX)
    expect(CHAT_READ_CACHE_MAX).toBe(8)
    expect(CHAT_PATH_CACHE_MAX).toBe(200)
  })
})
