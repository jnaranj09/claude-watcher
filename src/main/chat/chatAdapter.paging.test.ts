// Invariant I19 of the phone Chat view (spec 2026-12-16 "Invariants"; D4, E13): folds across pages,
// with a small injected read budget. (a) A run of 5 tool calls that does not fit the rest of a page
// but fits one page appears as ONE `tools { count: 5 }` on the next page, its id its newest line.
// (b) A run larger than one page's budget appears as two or more `tools` items whose counts add up
// to the number of calls, each call once.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, expect, it } from 'vitest'
import { CHAT_PAGE_BYTES_MAX, type ChatItem } from '../../shared/remote/chat'
import { buildPage, createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import {
  assistantText,
  chain,
  itemIdOf,
  linesBackward,
  toolResult,
  toolUse,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

const lexer = (src: string): unknown[] => new Lexer().lex(src)
const bytesOf = (lines: readonly Built[]): number =>
  lines.reduce((n, b) => n + Buffer.byteLength(b.line, 'utf8') + 1, 0)

type Page = Awaited<ReturnType<typeof buildPage>>

async function pageAt(
  text: string,
  readMax: number,
  at: { from?: number; uuid: string | null }
): Promise<Page> {
  return buildPage(
    linesBackward(text, { lineMax: readMax, ...(at.from === undefined ? {} : { from: at.from }) }),
    { uuid: at.uuid },
    {
      readMax,
      pageBytesMax: CHAT_PAGE_BYTES_MAX,
      seams: { lexer, clock: () => 0, lexCache: createLexCache() },
      onSkipped: () => undefined,
      onLexFailed: () => undefined
    }
  )
}

const toolsOf = (items: readonly ChatItem[]): Array<Extract<ChatItem, { kind: 'tools' }>> =>
  items.filter((i): i is Extract<ChatItem, { kind: 'tools' }> => i.kind === 'tools')

/** `user → answer → (tool call, tool result) × names → answer`. */
function foldTranscript(names: readonly string[], lastAnswer: string): Built[] {
  return chain(
    (p) => user('start', { parentUuid: p }),
    (p) => assistantText('before the tools', { parentUuid: p }),
    ...names.flatMap((name) => [
      (p: string | null) => toolUse(name, { parentUuid: p }),
      (p: string | null) => toolResult(50, { parentUuid: p })
    ]),
    (p) => assistantText(lastAnswer, { parentUuid: p })
  )
}

describe('I19: folds across pages', () => {
  it('(a) a run of 5 calls that does not fit the rest of a page comes whole on the next page, id = its newest line', async () => {
    const names = ['Bash', 'Read', 'Bash', 'Grep', 'Read']
    const lines = foldTranscript(names, 'a'.repeat(3000))
    const text = transcriptOf(lines)
    // Everything older than the last answer fits one page; the last answer plus it does not.
    const readMax = bytesOf(lines.slice(0, -1)) + 100
    const first = await pageAt(text, readMax, { uuid: null })
    expect(toolsOf(first.items)).toEqual([])
    expect(first.earlier).not.toBeNull()
    const second = await pageAt(text, readMax, {
      from: first.earlier?.offset ?? 0,
      uuid: first.earlier?.uuid ?? null
    })
    const newestCall = lines[lines.length - 3] as Built
    expect(toolsOf(second.items)).toEqual([
      {
        kind: 'tools',
        id: itemIdOf(text, newestCall),
        names: ['Bash', 'Read', 'Grep'],
        more: false,
        count: 5
      }
    ])
  })

  it('(b) a run larger than one page comes as two or more folds whose counts add up, each call once', async () => {
    const calls = 40
    const lines = foldTranscript(
      Array.from({ length: calls }, () => 'Bash'),
      'done'
    )
    const text = transcriptOf(lines)
    const readMax = bytesOf(lines.slice(2, 22)) // about ten calls with their results
    const folds: Array<Extract<ChatItem, { kind: 'tools' }>> = []
    let at: { from?: number; uuid: string | null } = { uuid: null }
    for (let k = 0; k < 1000; k++) {
      const page = await pageAt(text, readMax, at)
      folds.push(...toolsOf(page.items))
      if (page.earlier === null || page.gap) break
      at = { from: page.earlier.offset, uuid: page.earlier.uuid }
    }
    expect(folds.length).toBeGreaterThanOrEqual(2)
    expect(folds.reduce((n, f) => n + f.count, 0)).toBe(calls)
    expect(new Set(folds.map((f) => f.id)).size).toBe(folds.length)
  })
})
