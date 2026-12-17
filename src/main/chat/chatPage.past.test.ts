// Invariant I23 (main half) of the phone Chat view (spec 2026-12-16 "Invariants"; G4, D21): a Past
// target resolves by record id only, and the page shows that record's conversation; an unknown id
// answers `session_not_found` and reads nothing.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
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

const pathFor = (id: string): string => `/cfg/projects/-work/${id}.jsonl`

function rig(records: readonly string[]): {
  service: ReturnType<typeof createChatService>
  fs: ReturnType<typeof memoryFs>
  located: string[]
  texts: Map<string, { text: string; lines: Built[] }>
} {
  const texts = new Map<string, { text: string; lines: Built[] }>()
  for (const id of records) {
    const lines = chain(
      (p) => user(`prompt of ${id.slice(-4)}`, { parentUuid: p, sessionId: id }),
      (p) => assistantText(`answer of ${id.slice(-4)}`, { parentUuid: p, sessionId: id })
    )
    texts.set(id, { text: transcriptOf(lines), lines })
  }
  const fs = memoryFs(
    new Map([...texts].map(([id, t]) => [pathFor(id), Buffer.from(t.text, 'utf8')]))
  )
  const located: string[] = []
  const source = createChatSource({
    projectsDir: '/cfg/projects',
    realpath: (p: string) => p,
    locate: (id: string): TranscriptLocation => {
      located.push(id)
      return texts.has(id) ? { kind: 'found', path: pathFor(id) } : { kind: 'missing' }
    },
    hub: { sessionIdForTerminal: () => null, transcriptGrown: () => false },
    past: { has: (id: string) => records.includes(id) },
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
  return { service, fs, located, texts }
}

describe('I23 (main half): a Past target', () => {
  it("resolves by record id and shows that record's items", async () => {
    const a = nextUuid()
    const b = nextUuid()
    const r = rig([a, b])
    const t = r.texts.get(b) as { text: string; lines: Built[] }
    const out = await r.service.page({ kind: 'past', id: b })
    expect(out).toMatchObject({
      ok: true,
      body: {
        sessionId: b,
        earlier: null,
        gap: false,
        items: [
          {
            kind: 'prompt',
            id: itemIdOf(t.text, t.lines[0] as Built),
            text: `prompt of ${b.slice(-4)}`
          },
          {
            kind: 'answer',
            id: itemIdOf(t.text, t.lines[1] as Built),
            raw: `answer of ${b.slice(-4)}`
          }
        ]
      }
    })
    expect(new Set(r.located)).toEqual(new Set([b]))
    expect(new Set(r.fs.reads.map((x) => x.path))).toEqual(new Set([pathFor(b)]))
  })

  it('an unknown record id answers session_not_found (404) and reads nothing', async () => {
    const r = rig([nextUuid()])
    const out = await r.service.page({ kind: 'past', id: nextUuid() })
    expect(out).toEqual({ ok: false, status: 404, code: 'session_not_found' })
    expect(r.fs.reads).toEqual([])
  })

  it('chat.item on a Past target answers the text of that record’s answer', async () => {
    const a = nextUuid()
    const r = rig([a])
    const t = r.texts.get(a) as { text: string; lines: Built[] }
    expect(
      await r.service.item({ kind: 'past', id: a }, itemIdOf(t.text, t.lines[1] as Built))
    ).toEqual({ ok: true, body: { text: `answer of ${a.slice(-4)}` } })
  })
})
