// Invariant I11 of the phone Chat view (spec 2026-12-16 "Invariants"; CLAUDE.md,
// `.claude/rules/zod-boundaries.md`): no transcript text, path or cursor reaches a log. A canary
// string sits in a prompt, a message, a tool name, the path and a cursor, driven through skipped
// lines, a lexer throw, a bad cursor, a refused path and a read error: no log line (the injected
// `log` and the console) holds it, and each holds `code=`.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TranscriptLocation } from '../pty/claudeTranscript'
import { createLexCache } from './chatAdapter'
import { createChatService } from './chatPage'
import { createChatSource } from './chatSource'
import {
  assistantText,
  chain,
  memoryFs,
  nextUuid,
  toolResult,
  toolUse,
  transcriptOf,
  unknownType,
  user
} from './test/transcriptBuilder'

const CANARY = 'K9CANARYq7'
const PROJECTS = `/home/${CANARY}/.claude/projects`

let logs: string[]
const consoleLines: string[] = []

beforeEach(() => {
  logs = []
  consoleLines.length = 0
  for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push(args.map(String).join(' '))
    })
  }
})
afterEach(() => {
  vi.restoreAllMocks()
})

function transcript(id: string): string {
  const lines = chain(
    (p) => user(`a prompt with ${CANARY}`, { parentUuid: p, sessionId: id }),
    (p) => toolUse(`Tool${CANARY}`, { parentUuid: p, sessionId: id }),
    (p) => toolResult(10, { parentUuid: p, sessionId: id }),
    (p) => unknownType({ parentUuid: p, sessionId: id }),
    (p) =>
      assistantText(`# ${CANARY}\n\na message with ${CANARY}`, { parentUuid: p, sessionId: id })
  )
  // A line that is not JSON and an entry of an unknown type, both carrying the canary.
  return (
    `not json ${CANARY}\n` +
    `${JSON.stringify({ type: CANARY, uuid: nextUuid(), parentUuid: null, text: CANARY })}\n` +
    transcriptOf(lines)
  )
}

function rig(opts: {
  id: string
  realpath?: (p: string) => string
  readFails?: boolean
  grown?: boolean
  located?: TranscriptLocation
}): ReturnType<typeof createChatService> {
  const path = `${PROJECTS}/-work-${CANARY}/${opts.id}.jsonl`
  const fs = memoryFs(new Map([[path, Buffer.from(transcript(opts.id), 'utf8')]]))
  const source = createChatSource({
    projectsDir: PROJECTS,
    realpath: opts.realpath ?? ((p: string) => p),
    locate: (): TranscriptLocation => opts.located ?? { kind: 'found', path },
    hub: {
      sessionIdForTerminal: (t: string) => (t === 't1' ? opts.id : null),
      transcriptGrown: () => opts.grown ?? false
    },
    past: { has: () => true },
    log: (line: string) => void logs.push(line)
  })
  return createChatService({
    source,
    fs: opts.readFails
      ? {
          size: fs.size,
          mtimeMs: fs.mtimeMs,
          read: () => Promise.reject(new Error(`EIO: i/o error, read '${path}' ${CANARY}`))
        }
      : fs,
    lexer: () => {
      throw new RangeError(`Maximum call stack size exceeded ${CANARY}`)
    },
    clock: () => 0,
    lexCache: createLexCache(),
    log: (line: string) => void logs.push(line)
  })
}

function expectNoCanary(): void {
  const all = [...logs, ...consoleLines]
  for (const line of all) {
    expect(line).not.toContain(CANARY)
    expect(line).toContain('code=')
  }
}

describe('I11: no transcript text, path or cursor reaches a log', () => {
  it('skipped lines and a lexer throw log codes only', async () => {
    const id = nextUuid()
    expect(await rig({ id }).page({ kind: 'past', id })).toMatchObject({ ok: true })
    expect(logs.some((l) => l.includes('code=chat_lines_skipped'))).toBe(true)
    expect(logs.some((l) => l.includes('code=chat_lex_failed'))).toBe(true)
    expectNoCanary()
  })

  it.each([
    ['a malformed cursor', CANARY],
    ['a cursor with the canary as its offset', `v1.SESSION.${CANARY}.x`],
    ['a stale cursor', `v1.${nextUuid()}.10.${nextUuid()}`]
  ])('%s logs no cursor', async (_n, cursorTemplate) => {
    const id = nextUuid()
    const service = rig({ id })
    await service.page({ kind: 'past', id })
    await service.page({ kind: 'past', id }, `${cursorTemplate.replace('SESSION', id)}${CANARY}`)
    await service.item({ kind: 'past', id }, `${CANARY}:${CANARY}`)
    expectNoCanary()
  })

  it('a path refused by the real-path check logs no path', async () => {
    const id = nextUuid()
    // Only the transcript resolves outside the projects folder; the folder itself is real.
    const realpath = (p: string): string =>
      p.endsWith('.jsonl') ? `/elsewhere/${CANARY}/x.jsonl` : p
    const out = await rig({ id, realpath }).page({
      kind: 'past',
      id
    })
    expect(out).toMatchObject({ ok: false, code: 'transcript_missing' })
    expect(logs.some((l) => l.includes('code=chat_path_refused'))).toBe(true)
    expectNoCanary()
  })

  it('a grown live transcript that cannot be found logs its code, no path', async () => {
    const id = nextUuid()
    await rig({ id, grown: true, located: { kind: 'missing' } }).page({
      kind: 'live',
      terminalId: 't1'
    })
    expect(logs.some((l) => l.includes('code=chat_transcript_missing'))).toBe(true)
    expectNoCanary()
  })

  it('a read error logs no path and no message', async () => {
    const id = nextUuid()
    const out = await rig({ id, readFails: true }).page({ kind: 'past', id })
    expect(out).toMatchObject({ ok: false })
    expectNoCanary()
  })
})
