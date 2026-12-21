// Invariant I10 of the phone Chat view (spec 2026-12-16 "Invariants"; ADR 0003 decision 5, D25,
// D28): bounded work. A page reads at most `CHAT_PAGE_READ_MAX` bytes; its answer is at most
// `CHAT_PAGE_BYTES_MAX`, measured as `Buffer.byteLength(JSON.stringify(answer), 'utf8')`; no line
// over `CHAT_LINE_MAX` is held whole; `marked` never gets more than `CHAT_LEX_MAX`; a text over
// `CHAT_COPY_MAX` answers `too_large`. The reader on a counting fake file (a 20 MB line, a 90 MB
// file); generated CJK, 4-byte and control characters; cap and cap+1 cases.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  CHAT_CHUNK_BYTES,
  CHAT_COPY_MAX,
  CHAT_ITEM_TEXT_MAX,
  CHAT_LEX_MAX,
  CHAT_LINE_MAX,
  CHAT_PAGE_BYTES_MAX,
  CHAT_PAGE_READ_MAX,
  type ChatItem
} from '../../shared/remote/chat'
import type { TranscriptLocation } from '../pty/claudeTranscript'
import { createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import { createChatService } from './chatPage'
import { readBackward } from './chatReader'
import { createChatSource } from './chatSource'
import {
  assistantText,
  attachment,
  chain,
  itemIdOf,
  memoryFs,
  nextUuid,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

interface CountingFs {
  size(path: string): Promise<number>
  mtimeMs(path: string): Promise<number>
  read(path: string, position: number, length: number): Promise<Buffer>
  bytesRead(): number
}

/** A file that is `head`, then `repeat` `count` times, then `tail`, built on demand (never held
 *  whole), counting every byte it hands out. */
function patternFs(
  path: string,
  parts: { head: Buffer; repeat: Buffer; count: number; tail: Buffer }
): CountingFs {
  const { head, repeat, count, tail } = parts
  const repEnd = head.length + repeat.length * count
  const size = repEnd + tail.length
  let bytes = 0
  const check = (p: string): void => {
    if (p !== path) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  }
  return {
    bytesRead: () => bytes,
    size: async (p) => {
      check(p)
      return size
    },
    mtimeMs: async (p) => {
      check(p)
      return 1_000
    },
    read: async (p, position, length) => {
      check(p)
      const start = Math.max(0, position)
      const end = Math.min(size, position + length)
      const out = Buffer.alloc(Math.max(0, end - start))
      let at = start
      while (at < end) {
        if (at < head.length) {
          const stop = Math.min(end, head.length)
          head.copy(out, at - start, at, stop)
          at = stop
        } else if (at < repEnd) {
          const stop = Math.min(end, repEnd)
          const phase = (at - head.length) % repeat.length
          const rotated = Buffer.concat([repeat.subarray(phase), repeat.subarray(0, phase)])
          out.fill(rotated, at - start, stop - start)
          at = stop
        } else {
          tail.copy(out, at - start, at - repEnd, end - repEnd)
          at = end
        }
      }
      bytes += out.length
      return out
    }
  }
}

function serviceOver(
  id: string,
  path: string,
  fs: Pick<CountingFs, 'size' | 'mtimeMs' | 'read'>,
  lexer: (src: string) => unknown[] = (src) => new Lexer().lex(src)
): ReturnType<typeof createChatService> {
  const source = createChatSource({
    projectsDir: '/cfg/projects',
    realpath: (p: string) => p,
    locate: (x: string): TranscriptLocation =>
      x === id ? { kind: 'found', path } : { kind: 'missing' },
    hub: { sessionIdForTerminal: () => null, transcriptGrown: () => false },
    past: { has: () => true },
    log: () => undefined
  })
  return createChatService({
    source,
    fs,
    lexer,
    clock: () => 0,
    lexCache: createLexCache(),
    log: () => undefined
  })
}

const pathFor = (id: string): string => `/cfg/projects/-work/${id}.jsonl`
const bodyOf = (out: unknown): { sessionId: string; items: ChatItem[]; earlier: string | null } =>
  (out as { body: { sessionId: string; items: ChatItem[]; earlier: string | null } }).body

describe('I10: bounded reads', () => {
  it('a 20 MB line: the reader never hands it over whole and reads at most CHAT_PAGE_READ_MAX', async () => {
    const path = '/cfg/projects/-work/big.jsonl'
    const older = user('older', { parentUuid: null })
    const newer = user('newer', { parentUuid: older.uuid })
    const fs = patternFs(path, {
      head: Buffer.from(`${older.line}\n`),
      repeat: Buffer.from('x'),
      count: 20 * 1024 * 1024,
      tail: Buffer.from(`\n${newer.line}\n`)
    })
    const size = await fs.size(path)
    const seen: Array<{ offset: number; text?: string; oversize?: boolean }> = []
    for await (const line of readBackward(fs, path, size, {
      chunk: CHAT_CHUNK_BYTES,
      lineMax: CHAT_LINE_MAX,
      readMax: CHAT_PAGE_READ_MAX
    })) {
      seen.push(line)
      if (seen.length > 1000) break
    }
    expect(seen[0]).toEqual({
      offset: size - Buffer.byteLength(`${newer.line}\n`),
      text: newer.line
    })
    for (const line of seen) {
      expect(Buffer.byteLength(line.text ?? '', 'utf8')).toBeLessThanOrEqual(CHAT_LINE_MAX)
    }
    expect(fs.bytesRead()).toBeLessThanOrEqual(CHAT_PAGE_READ_MAX)
  })

  it('a 90 MB file: one page reads at most CHAT_PAGE_READ_MAX bytes and still answers', async () => {
    const id = nextUuid()
    const path = pathFor(id)
    const filler = attachment({ parentUuid: nextUuid(), sessionId: id })
    const repeat = Buffer.from(`${filler.line}\n`)
    const newest = user('the newest prompt', { parentUuid: filler.uuid, sessionId: id })
    const fs = patternFs(path, {
      head: Buffer.alloc(0),
      repeat,
      count: Math.ceil((90 * 1024 * 1024) / repeat.length),
      tail: Buffer.from(`${newest.line}\n`)
    })
    const out = await serviceOver(id, path, fs).page({ kind: 'past', id })
    expect(out).toMatchObject({ ok: true })
    expect(bodyOf(out).items.map((i) => i.kind)).toEqual(['prompt'])
    expect(bodyOf(out).earlier).not.toBeNull()
    expect(fs.bytesRead()).toBeLessThanOrEqual(CHAT_PAGE_READ_MAX)
  })
})

const PAGE_CHARS = ['漢', '😀', '𝄞', '\u0001', '\u001f', '"', '\\', 'a', '\n', '\t']

/** `pattern` repeated to about `bytes` UTF-8 bytes. */
function textOfBytes(pattern: readonly string[], bytes: number): string {
  let out = ''
  let n = 0
  for (let i = 0; n < bytes; i++) {
    const ch = pattern[i % pattern.length] ?? 'a'
    out += ch
    n += Buffer.byteLength(ch, 'utf8')
  }
  return out
}

describe('I10: bounded answers', () => {
  it('a page of long CJK, 4-byte and control-character answers is at most CHAT_PAGE_BYTES_MAX as JSON', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...PAGE_CHARS), { minLength: 1, maxLength: 6 }),
        async (pattern) => {
          const id = nextUuid()
          const text = textOfBytes(pattern, 40 * 1024)
          const lines = chain(
            (p) => user('go', { parentUuid: p, sessionId: id }),
            ...Array.from(
              { length: 30 },
              () => (p: string | null) => assistantText(text, { parentUuid: p, sessionId: id })
            )
          )
          const files = new Map([[pathFor(id), Buffer.from(transcriptOf(lines), 'utf8')]])
          const out = await serviceOver(id, pathFor(id), memoryFs(files)).page({ kind: 'past', id })
          expect(out).toMatchObject({ ok: true })
          const body = bodyOf(out)
          expect(body.items.length).toBeGreaterThan(0)
          expect(Buffer.byteLength(JSON.stringify(body), 'utf8')).toBeLessThanOrEqual(
            CHAT_PAGE_BYTES_MAX
          )
        }
      ),
      { numRuns: 10 }
    )
  })

  async function oneAnswer(
    text: string,
    lexer?: (src: string) => unknown[]
  ): Promise<{
    service: ReturnType<typeof createChatService>
    id: string
    itemId: string
    body: ReturnType<typeof bodyOf>
  }> {
    const id = nextUuid()
    const lines = chain(
      (p) => user('go', { parentUuid: p, sessionId: id }),
      (p) => assistantText(text, { parentUuid: p, sessionId: id })
    )
    const file = transcriptOf(lines)
    const service = serviceOver(
      id,
      pathFor(id),
      memoryFs(new Map([[pathFor(id), Buffer.from(file, 'utf8')]])),
      lexer
    )
    const out = await service.page({ kind: 'past', id })
    return { service, id, itemId: itemIdOf(file, lines[1] as Built), body: bodyOf(out) }
  }

  it.each([
    ['exactly the cap', '😀'.repeat(CHAT_LEX_MAX / 4), CHAT_LEX_MAX],
    ['the cap + 1', `${'😀'.repeat(CHAT_LEX_MAX / 4)}a`, null]
  ])('marked gets at most CHAT_LEX_MAX bytes: %s', async (_n, text, exact) => {
    const sizes: number[] = []
    await oneAnswer(text, (src) => {
      sizes.push(Buffer.byteLength(src, 'utf8'))
      return new Lexer().lex(src)
    })
    expect(sizes.length).toBe(1)
    expect(sizes[0]).toBeLessThanOrEqual(CHAT_LEX_MAX)
    expect(exact === null || sizes[0] === exact).toBe(true)
  })

  it.each([
    ['exactly the cap', '😀'.repeat(CHAT_ITEM_TEXT_MAX / 4), false],
    ['the cap + 1', `${'😀'.repeat(CHAT_ITEM_TEXT_MAX / 4)}a`, true]
  ])('an answer of %s of CHAT_ITEM_TEXT_MAX: cut = %s', async (_n, text, cut) => {
    const { body } = await oneAnswer(text)
    expect(body.items[1]).toMatchObject({ kind: 'answer', cut })
  })

  it('a text of exactly CHAT_COPY_MAX bytes is answered whole by chat.item', async () => {
    const text = '😀'.repeat(CHAT_COPY_MAX / 4)
    const { service, id, itemId } = await oneAnswer(text)
    expect(await service.item({ kind: 'past', id }, itemId)).toEqual({ ok: true, body: { text } })
  })

  it('a text of CHAT_COPY_MAX + 1 bytes answers too_large (413)', async () => {
    const { service, id, itemId } = await oneAnswer(`${'😀'.repeat(CHAT_COPY_MAX / 4)}a`)
    expect(await service.item({ kind: 'past', id }, itemId)).toEqual({
      ok: false,
      status: 413,
      code: 'too_large'
    })
  })
})
