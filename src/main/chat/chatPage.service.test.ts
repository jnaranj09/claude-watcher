// The page service's own rules beyond the locked invariants (spec 2026-12-16 "Main",
// `chatPage.ts`, `chatReader.ts`, M4): the read cache answers a repeated pull without reading, but
// never keeps a page the lex budget left partly plain; a read that gets ENOENT drops the cached
// path; an item id must name a line START; the reader never hands over an unterminated last line
// and reports an oversize line at its start; `nodeChatFs` reads a real file; the newest page counts
// an unterminated tail against the read budget, so a large tail never turns into a false gap.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHAT_PAGE_LEX_MS, type ChatItem } from '../../shared/remote/chat'
import type { TranscriptLocation } from '../pty/claudeTranscript'
import { createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import { createChatService, type ReadLimits } from './chatPage'
import { nodeChatFs, readBackward, type ChatFs } from './chatReader'
import { createChatSource } from './chatSource'
import {
  assistantText,
  chain,
  memoryFs,
  nextUuid,
  steppingClock,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

const pathFor = (id: string): string => `/cfg/projects/-work/${id}.jsonl`

function rig(
  id: string,
  files: Map<string, Buffer>,
  opts: { clock?: () => number; fs?: ChatFs; limits?: ReadLimits } = {}
): { service: ReturnType<typeof createChatService>; located: string[] } {
  const located: string[] = []
  const source = createChatSource({
    projectsDir: '/cfg/projects',
    realpath: (p: string) => p,
    locate: (x: string): TranscriptLocation => {
      located.push(x)
      return files.has(pathFor(x)) ? { kind: 'found', path: pathFor(x) } : { kind: 'missing' }
    },
    hub: { sessionIdForTerminal: () => null, transcriptGrown: () => false },
    past: { has: (x: string) => x === id },
    log: () => undefined
  })
  const service = createChatService({
    source,
    fs: opts.fs ?? memoryFs(files),
    lexer: (src: string) => new Lexer().lex(src),
    clock: opts.clock ?? (() => 0),
    lexCache: createLexCache(),
    log: () => undefined,
    ...(opts.limits === undefined ? {} : { limits: opts.limits })
  })
  return { service, located }
}

function headed(id: string, n: number): Built[] {
  return chain(
    (p) => user('go', { parentUuid: p, sessionId: id }),
    ...Array.from(
      { length: n },
      (_, i) => (p: string | null) =>
        assistantText(`# T${i}\n\nbody`, { parentUuid: p, sessionId: id })
    )
  )
}

type Answer = Extract<ChatItem, { kind: 'answer' }>
const answersOf = (out: unknown): Answer[] =>
  (out as { body: { items: ChatItem[] } }).body.items.filter(
    (i): i is Answer => i.kind === 'answer'
  )

describe('the read cache', () => {
  it('a repeated pull of an unchanged file reads nothing', async () => {
    const id = nextUuid()
    const fs = memoryFs(new Map([[pathFor(id), Buffer.from(transcriptOf(headed(id, 3)))]]))
    const { service } = rig(id, new Map([[pathFor(id), Buffer.alloc(0)]]), { fs })
    const first = await service.page({ kind: 'past', id })
    const readsAfterFirst = fs.reads.length
    expect(await service.page({ kind: 'past', id })).toEqual(first)
    expect(fs.reads.length).toBe(readsAfterFirst)
  })

  it('a page the lex budget left partly plain is not cached: the next pull lexes it', async () => {
    const id = nextUuid()
    const clock = steppingClock(CHAT_PAGE_LEX_MS / 3)
    const files = new Map([[pathFor(id), Buffer.from(transcriptOf(headed(id, 10)))]])
    const { service } = rig(id, files, { clock: clock.now })
    const first = answersOf(await service.page({ kind: 'past', id }))
    expect(first.some((a) => a.blocksCut)).toBe(true)
    clock.set(0)
    const second = answersOf(await service.page({ kind: 'past', id }))
    expect(second.every((a) => !a.blocksCut && a.blocks[0]?.kind === 'heading')).toBe(true)
  })
})

describe('a read that gets ENOENT', () => {
  it('answers transcript_missing and drops the cached path, so the next call locates again', async () => {
    const id = nextUuid()
    const files = new Map([[pathFor(id), Buffer.from(transcriptOf(headed(id, 1)))]])
    const inner = memoryFs(files)
    let gone = false
    const enoent = (): Promise<never> =>
      Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
    const fs: ChatFs = {
      size: (p) => (gone ? enoent() : inner.size(p)),
      mtimeMs: (p) => inner.mtimeMs(p),
      read: (p, at, n) => inner.read(p, at, n)
    }
    const { service, located } = rig(id, files, { fs })
    expect(await service.page({ kind: 'past', id })).toMatchObject({ ok: true })
    expect(await service.page({ kind: 'past', id })).toMatchObject({ ok: true })
    expect(located).toHaveLength(1)
    gone = true
    expect(await service.page({ kind: 'past', id })).toEqual({
      ok: false,
      status: 409,
      code: 'transcript_missing'
    })
    gone = false
    expect(await service.page({ kind: 'past', id })).toMatchObject({ ok: true })
    expect(located).toHaveLength(2)
  })
})

describe('the newest page with an unterminated tail', () => {
  it('lines near the line cap plus a large unterminated tail still answer earlier, not a gap', async () => {
    // Small limits: the adapter's budget is 4096 - 1024 - 64 = 3008 bytes.
    const limits = { chunk: 64, lineMax: 1024, readMax: 4096 }
    const id = nextUuid()
    const overhead =
      assistantText('a'.repeat(10), { parentUuid: nextUuid(), sessionId: id }).line.length - 10
    const text = 'a'.repeat(1000 - overhead) // each answer line is 1000 bytes, under lineMax
    const lines = chain(
      (p) => user('go', { parentUuid: p, sessionId: id }),
      ...Array.from(
        { length: 10 },
        () => (p: string | null) => assistantText(text, { parentUuid: p, sessionId: id })
      )
    )
    // A line claude is still writing: 600 bytes with no newline yet.
    const file = transcriptOf(lines) + 'x'.repeat(600)
    const files = new Map([[pathFor(id), Buffer.from(file)]])
    const { service } = rig(id, files, { limits })
    const out = await service.page({ kind: 'past', id })
    expect(out).toMatchObject({ ok: true, body: { gap: false } })
    expect((out as { body: { earlier: string | null } }).body.earlier).not.toBeNull()
    expect(answersOf(out).length).toBeGreaterThan(0)
  })
})

describe('chat.item reads a line start only', () => {
  it('an offset inside a line, even where a whole answer line follows, is item_stale', async () => {
    const id = nextUuid()
    const answer = assistantText('hidden', { parentUuid: null, sessionId: id })
    // One line of junk that ends with a whole answer line: its offset is not a line start.
    const text = `junk${answer.line}\n`
    const files = new Map([[pathFor(id), Buffer.from(text)]])
    const { service } = rig(id, files)
    expect(await service.item({ kind: 'past', id }, `4:${answer.uuid}`)).toEqual({
      ok: false,
      status: 409,
      code: 'item_stale'
    })
  })
})

describe('readBackward', () => {
  const opts = { chunk: 4, lineMax: 8, readMax: 1024 }
  async function all(text: string): Promise<unknown[]> {
    const path = '/f'
    const fs = memoryFs(new Map([[path, Buffer.from(text)]]))
    const out: unknown[] = []
    for await (const line of readBackward(fs, path, Buffer.byteLength(text), opts)) out.push(line)
    return out
  }

  it('never hands over a last line with no newline (claude is still writing it)', async () => {
    expect(await all('one\ntwo\nthr')).toEqual([
      { offset: 4, text: 'two' },
      { offset: 0, text: 'one' }
    ])
  })

  it('reports a line over lineMax at its start, and goes on with the older lines', async () => {
    expect(await all('a\nxxxxxxxxxxxx\nb\n')).toEqual([
      { offset: 15, text: 'b' },
      { offset: 2, oversize: true },
      { offset: 0, text: 'a' }
    ])
  })
})

describe('nodeChatFs', () => {
  it('feeds the reader the lines of a real file, newest first', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'chat-fs-'))
    try {
      const path = join(dir, 'x.jsonl')
      writeFileSync(path, 'first\nsecond\n')
      const size = await nodeChatFs.size(path)
      const out: unknown[] = []
      for await (const line of readBackward(nodeChatFs, path, size, {
        chunk: 4,
        lineMax: 64,
        readMax: 1024
      })) {
        out.push(line)
      }
      expect(out).toEqual([
        { offset: 6, text: 'second' },
        { offset: 0, text: 'first' }
      ])
      expect(await nodeChatFs.mtimeMs(path)).toBeGreaterThan(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
