// `queued` on `chat.page` (spec 2026-12-23 phone chat composer, "Main"): only a newest page has it,
// only when something is queued, and it never takes the page over its byte cap. The replay rules
// themselves are pinned by `queue.invariant.test.ts`.
import { describe, expect, it } from 'vitest'
import { CHAT_PAGE_BYTES_MAX, CHAT_QUEUED_MAX, type ChatPage } from '../../shared/remote/chat'
import { TranscriptEntrySchema } from '../../shared/schemas/transcriptEntry'
import { createLexCache } from './chatAdapter'
import { queueEvent } from './chatAdapter/queue'
import { createChatService, type ChatService } from './chatPage'
import { createChatSource } from './chatSource'
import { queueOperation } from './test/queueLines'
import { memoryFs, nextUuid, transcriptOf, user, type Built } from './test/transcriptBuilder'

const ID = nextUuid()
const PATH = `/cfg/projects/-work/${ID}.jsonl`

function serviceOf(lines: readonly Built[], log: string[] = []): ChatService {
  const files = new Map([[PATH, Buffer.from(transcriptOf(lines))]])
  const source = createChatSource({
    projectsDir: '/cfg/projects',
    realpath: (p) => p,
    locate: () => ({ kind: 'found', path: PATH }),
    hub: { sessionIdForTerminal: () => null, transcriptGrown: () => false },
    past: { has: () => true },
    log: () => undefined
  })
  return createChatService({
    source,
    fs: memoryFs(files),
    lexer: () => [],
    clock: () => 0,
    lexCache: createLexCache(),
    log: (line) => void log.push(line)
  })
}

async function pageOf(service: ChatService, before?: string): Promise<ChatPage> {
  const out = await service.page({ kind: 'past', id: ID }, before)
  if (!out.ok) throw new Error(out.code)
  return out.body
}

const first = user('start', { parentUuid: null })
const enqueue = (text?: string): Built => queueOperation('enqueue', text)

describe('chat.page queued', () => {
  it('a newest page names the texts still queued, and counts no queue line as skipped', async () => {
    const log: string[] = []
    const lines = [
      first,
      enqueue(),
      queueOperation('dequeue'),
      enqueue('fix it'),
      queueOperation('popAll')
    ]
    expect((await pageOf(serviceOf(lines, log))).queued).toEqual(['fix it'])
    expect(log).toEqual([])
  })

  it('a page with nothing queued has no queued key', async () => {
    const page = await pageOf(serviceOf([first, enqueue('a'), queueOperation('dequeue')]))
    expect(page).not.toHaveProperty('queued')
  })

  it('a page asked with before never has it', async () => {
    const lines: Built[] = [first]
    let parent = first.uuid
    // Enough prompts that the newest page is full and hands out a cursor.
    for (let i = 0; i < 40; i++) {
      const line = user('x'.repeat(20_000), { parentUuid: parent })
      lines.splice(lines.length, 0, enqueue(`m${i}`), line)
      parent = line.uuid
    }
    lines.push(enqueue('last'))
    const service = serviceOf(lines)
    const newest = await pageOf(service)
    expect(newest.queued).toContain('last')
    expect(newest.earlier).not.toBeNull()
    const older = await pageOf(service, newest.earlier ?? '')
    expect(older.items.length).toBeGreaterThan(0)
    expect(older).not.toHaveProperty('queued')
  })

  it('21 queued texts give the newest 20', async () => {
    const texts = Array.from({ length: CHAT_QUEUED_MAX + 1 }, (_, i) => `m${i}`)
    const page = await pageOf(serviceOf([first, ...texts.map((t) => enqueue(t))]))
    expect(page.queued).toEqual(texts.slice(1))
  })

  it('a full page with a full queue stays under the page cap', async () => {
    // Prompts: the adapter counts their bytes exactly (an answer reserves more than it takes).
    const lines: Built[] = [first]
    let parent = first.uuid
    for (let i = 0; i < 700; i++) {
      const line = user('y'.repeat(1000), { parentUuid: parent })
      lines.push(line)
      parent = line.uuid
    }
    for (let i = 0; i < CHAT_QUEUED_MAX; i++) lines.push(enqueue(`${i}`.padEnd(500, '€')))
    const page = await pageOf(serviceOf(lines))
    expect(page.queued).toHaveLength(CHAT_QUEUED_MAX)
    expect(page.earlier).not.toBeNull()
    expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(CHAT_PAGE_BYTES_MAX)
  })
})

describe('queueEvent', () => {
  it.each(['remove', 'popAll'] as const)('a %s with no content is no event', (operation) => {
    const eventOf = (line: Built): unknown =>
      queueEvent(TranscriptEntrySchema.parse(JSON.parse(line.line)))
    expect(eventOf(queueOperation(operation, 'a'))).toEqual({ kind: 'leave', text: 'a' })
    expect(eventOf(queueOperation(operation))).toBeNull()
  })
})
