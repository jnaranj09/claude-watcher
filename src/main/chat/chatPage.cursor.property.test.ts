// Invariant I7 of the phone Chat view (spec 2026-12-16 "Invariants", "Cursor"; D34, D40, T-P15): a
// forged or stale cursor or item id gets `cursor_stale`, `item_stale` or `invalid_request` and reads
// nothing outside the file. fast-check over cursor and item id strings (random, another session,
// an offset past the end, negative, huge, a wrong uuid), against the page service over an
// in-memory file that logs every read.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { TranscriptLocation } from '../pty/claudeTranscript'
import { createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import { createChatService } from './chatPage'
import { createChatSource } from './chatSource'
import {
  assistantText,
  chain,
  itemIdOf,
  memoryFs,
  nextUuid,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

const ID = nextUuid()
const PATH = `/cfg/projects/-work/${ID}.jsonl`
const LINES: Built[] = chain(
  ...Array.from({ length: 10 }, (_, i) => [
    (p: string | null) => user(`prompt ${i}`, { parentUuid: p, sessionId: ID }),
    (p: string | null) => assistantText(`answer ${i}`, { parentUuid: p, sessionId: ID })
  ]).flat()
)
const TEXT = transcriptOf(LINES)
const SIZE = Buffer.byteLength(TEXT, 'utf8')
const UUIDS = LINES.map((b) => b.uuid)

function rig(): {
  service: ReturnType<typeof createChatService>
  fs: ReturnType<typeof memoryFs>
} {
  const fs = memoryFs(new Map([[PATH, Buffer.from(TEXT, 'utf8')]]))
  const source = createChatSource({
    projectsDir: '/cfg/projects',
    realpath: (p: string) => p,
    locate: (id: string): TranscriptLocation =>
      id === ID ? { kind: 'found', path: PATH } : { kind: 'missing' },
    hub: { sessionIdForTerminal: () => null, transcriptGrown: () => false },
    past: { has: () => true },
    log: () => undefined
  })
  const service = createChatService({
    source,
    fs,
    lexer: (src: string) => new Lexer().lex(src),
    clock: () => 0,
    lexCache: createLexCache(),
    log: () => undefined
  })
  return { service, fs }
}

const target = { kind: 'past' as const, id: ID }

/** `ok`, or the refusal's code. */
const outcome = (out: { ok: boolean; code?: string }): string =>
  out.ok ? 'ok' : (out.code ?? 'no-code')

/** Every read was of the transcript, inside it. */
function expectReadsInside(fs: ReturnType<typeof memoryFs>): void {
  for (const r of fs.reads) {
    expect(r.path).toBe(PATH)
    expect(r.position).toBeGreaterThanOrEqual(0)
    expect(r.position).toBeLessThanOrEqual(SIZE)
  }
}

const offsetArb = fc.oneof(
  fc.nat({ max: SIZE + 100 }).map(String),
  fc.integer({ min: -1_000_000, max: -1 }).map(String),
  fc.constant('9'.repeat(17)),
  fc.constant('9007199254740993'),
  fc.constant(''),
  fc.string({ maxLength: 8 })
)
const uuidArb = fc.oneof(fc.constantFrom(...UUIDS), fc.uuid(), fc.string({ maxLength: 40 }))

describe('I7: a forged or stale cursor reads nothing outside the file', () => {
  it('a random cursor string is refused (cursor_stale or invalid_request), reads inside the file', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 256 }), async (cursor) => {
        const { service, fs } = rig()
        const out = await service.page(target, cursor)
        expect(['cursor_stale', 'invalid_request']).toContain(outcome(out))
        expectReadsInside(fs)
      }),
      { numRuns: 300 }
    )
  })

  it('a cursor built from the grammar answers a page or a refusal, and reads only inside the file', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('v1', 'v2', ''),
        fc.oneof(fc.constant(ID), fc.uuid(), fc.string({ maxLength: 40 })),
        offsetArb,
        uuidArb,
        async (version, sessionId, offset, uuid) => {
          const { service, fs } = rig()
          const out = await service.page(target, `${version}.${sessionId}.${offset}.${uuid}`)
          expect(['ok', 'cursor_stale', 'invalid_request']).toContain(outcome(out))
          expectReadsInside(fs)
        }
      ),
      { numRuns: 300 }
    )
  })

  const inFile = UUIDS[3] ?? ''
  it.each([
    ['another session', `v1.${nextUuid()}.${SIZE}.${inFile}`, 'cursor_stale'],
    ['an offset past the end', `v1.${ID}.${SIZE + 1}.${inFile}`, 'cursor_stale'],
    ['a uuid not in the file', `v1.${ID}.${SIZE}.${nextUuid()}`, 'cursor_stale'],
    ['a negative offset', `v1.${ID}.-5.${inFile}`, 'invalid_request'],
    ['a 17-digit offset', `v1.${ID}.${'9'.repeat(17)}.${inFile}`, 'invalid_request'],
    ['an offset past the safe integers', `v1.${ID}.9007199254740993.${inFile}`, 'invalid_request'],
    ['another version', `v2.${ID}.${SIZE}.${inFile}`, 'invalid_request'],
    ['no fields', 'v1', 'invalid_request']
  ])('a cursor with %s → %s', async (_n, cursor, code) => {
    const { service, fs } = rig()
    expect(await service.page(target, cursor)).toMatchObject({ ok: false, code })
    expectReadsInside(fs)
  })
})

describe('I7: a forged or stale item id reads nothing outside the file', () => {
  it('a random item id is refused (item_stale or invalid_request), reads inside the file', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 80 }), async (itemId) => {
        const { service, fs } = rig()
        const out = await service.item(target, itemId)
        expect(['item_stale', 'invalid_request']).toContain(outcome(out))
        expectReadsInside(fs)
      }),
      { numRuns: 300 }
    )
  })

  it('an item id built from the grammar answers text or a refusal, and reads only inside the file', async () => {
    await fc.assert(
      fc.asyncProperty(offsetArb, uuidArb, fc.constantFrom('', ':1', ':2'), async (o, u, tail) => {
        const { service, fs } = rig()
        const out = await service.item(target, `${o}:${u}${tail}`)
        expect(['ok', 'item_stale', 'invalid_request']).toContain(outcome(out))
        expectReadsInside(fs)
      }),
      { numRuns: 300 }
    )
  })

  const answer = LINES[5] as Built
  const prompt = LINES[4] as Built
  const answerOffset = itemIdOf(TEXT, answer).split(':')[0] ?? ''
  it.each([
    ['a wrong uuid at a real line', `${answerOffset}:${nextUuid()}`, 'item_stale'],
    ['an offset past the end', `${SIZE + 10}:${answer.uuid}`, 'item_stale'],
    ['a negative offset', `-1:${answer.uuid}`, 'invalid_request'],
    ['a 17-digit offset', `${'9'.repeat(17)}:${answer.uuid}`, 'invalid_request'],
    ['the id of an item that is not an answer', itemIdOf(TEXT, prompt), 'invalid_request']
  ])('an item id with %s → %s', async (_n, itemId, code) => {
    const { service, fs } = rig()
    expect(await service.item(target, itemId)).toMatchObject({ ok: false, code })
    expectReadsInside(fs)
  })

  it("the answer's own id answers its whole text", async () => {
    const { service, fs } = rig()
    expect(await service.item(target, itemIdOf(TEXT, answer))).toEqual({
      ok: true,
      body: { text: 'answer 2' }
    })
    expectReadsInside(fs)
  })
})
