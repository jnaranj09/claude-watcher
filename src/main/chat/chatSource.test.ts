// Invariants I6 and I24 of the phone Chat view (spec 2026-12-16 "Invariants"; ADR 0003, D2, E27,
// T-P15). I6: main reads only `<real configDir>/projects/<one folder>/<sessionId>.jsonl` for a
// session id it resolved itself, re-checked on every page: a `.jsonl` that is a link pointing
// outside → `transcript_missing` (live and Past); a record's forged `transcriptPath` is never
// opened; a non-UUID id never becomes a path; a file swapped for an outward link after it was
// cached is refused. I24: a live target whose lookup is `missing` or `unknown` after its transcript
// grew → `transcript_missing` with `code=chat_transcript_missing`; before it grew → an empty page
// and no log. Real files in a temp folder (symlinks are the point), the real `locateTranscript`.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileStateOnDisk, locateTranscript, type TranscriptLocation } from '../pty/claudeTranscript'
import { createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import { createChatService } from './chatPage'
import { createChatSource } from './chatSource'
import { assistantText, chain, nextUuid, transcriptOf, user } from './test/transcriptBuilder'

let root: string
let projects: string
let outside: string
let logs: string[]
let grown: Set<string>
let terminals: Map<string, string>
let pastIds: Set<string>

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'chat-source-'))
  projects = join(root, 'config', 'projects')
  outside = join(root, 'outside')
  mkdirSync(join(projects, '-work-project'), { recursive: true })
  mkdirSync(outside, { recursive: true })
  logs = []
  grown = new Set()
  terminals = new Map()
  pastIds = new Set()
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const lookup = (id: string): TranscriptLocation =>
  locateTranscript({ projectsDir: projects, listDir: readdirSync, fileState: fileStateOnDisk }, id)

function source(
  locate: (id: string) => TranscriptLocation = lookup
): ReturnType<typeof createChatSource> {
  return createChatSource({
    projectsDir: projects,
    realpath: realpathSync,
    locate,
    hub: {
      sessionIdForTerminal: (t: string) => terminals.get(t) ?? null,
      transcriptGrown: (id: string) => grown.has(id)
    },
    past: { has: (id: string) => pastIds.has(id) },
    log: (line: string) => void logs.push(line)
  })
}

/** A `ChatFs` over the real disk that records every path it opens. */
function recordingFs(opened: string[]): {
  size(path: string): Promise<number>
  mtimeMs(path: string): Promise<number>
  read(path: string, position: number, length: number): Promise<Buffer>
} {
  return {
    size: async (path) => {
      opened.push(path)
      return (await stat(path)).size
    },
    mtimeMs: async (path) => {
      opened.push(path)
      return (await stat(path)).mtimeMs
    },
    read: async (path, position, length) => {
      opened.push(path)
      const handle = await open(path, 'r')
      try {
        const buf = Buffer.alloc(length)
        const { bytesRead } = await handle.read(buf, 0, length, position)
        return buf.subarray(0, bytesRead)
      } finally {
        await handle.close()
      }
    }
  }
}

function service(
  src: ReturnType<typeof createChatSource>,
  opened: string[] = []
): ReturnType<typeof createChatService> {
  return createChatService({
    source: src,
    fs: recordingFs(opened),
    lexer: (s: string) => new Lexer().lex(s),
    clock: () => 0,
    lexCache: createLexCache(),
    log: (line: string) => void logs.push(line)
  })
}

const conversation = (sessionId: string): string =>
  transcriptOf(
    chain(
      (p) => user('a prompt', { parentUuid: p, sessionId }),
      (p) => assistantText('an answer', { parentUuid: p, sessionId })
    )
  )

/** Write the session's file in the project folder (or a link there to `target`). */
function placeTranscript(id: string, linkTo?: string): string {
  const path = join(projects, '-work-project', `${id}.jsonl`)
  if (linkTo === undefined) writeFileSync(path, conversation(id))
  else symlinkSync(linkTo, path)
  return path
}

const missing = { ok: false, status: 409, code: 'transcript_missing' }

describe('I6: main reads only the transcript it found by session id', () => {
  it('a real transcript in the projects folder resolves, live and Past', () => {
    const id = nextUuid()
    placeTranscript(id)
    terminals.set('t1', id)
    pastIds.add(id)
    const src = source()
    const real = realpathSync(join(projects, '-work-project', `${id}.jsonl`))
    for (const target of [
      { kind: 'live', terminalId: 't1' },
      { kind: 'past', id }
    ] as const) {
      const r = src.resolve(target)
      expect(r).toMatchObject({ ok: true, sessionId: id })
      expect(realpathSync((r as { path: string }).path)).toBe(real)
    }
  })

  it.each(['live', 'past'] as const)(
    'a %s .jsonl that is a link pointing outside → transcript_missing, code=chat_path_refused',
    (kind) => {
      const id = nextUuid()
      const target = join(outside, `${id}.jsonl`)
      writeFileSync(target, conversation(id))
      placeTranscript(id, target)
      terminals.set('t1', id)
      grown.add(id)
      pastIds.add(id)
      const r = source().resolve(
        kind === 'live' ? { kind: 'live', terminalId: 't1' } : { kind: 'past', id }
      )
      expect(r).toEqual(missing)
      expect(logs.some((l) => l.includes('code=chat_path_refused'))).toBe(true)
    }
  )

  it("a Past record's forged transcriptPath is never opened", async () => {
    const id = nextUuid()
    const forged = join(outside, `${id}.jsonl`)
    writeFileSync(forged, conversation(id))
    // The record names the forged file; the store only says the id exists.
    const records = [{ id, transcriptPath: forged }]
    const src = createChatSource({
      projectsDir: projects,
      realpath: realpathSync,
      locate: lookup,
      hub: { sessionIdForTerminal: () => null, transcriptGrown: () => false },
      past: { has: (x: string) => records.some((r) => r.id === x) },
      log: (line: string) => void logs.push(line)
    })
    const opened: string[] = []
    expect(src.resolve({ kind: 'past', id })).toEqual(missing)
    expect(await service(src, opened).page({ kind: 'past', id })).toMatchObject(missing)
    expect(opened).not.toContain(forged)
  })

  it.each([
    ['a path', '../../outside/x'],
    ['a relative name', 'x'],
    ['a uuid with a slash', `${nextUuid()}/..`]
  ])('a non-UUID session id (%s) never becomes a path', (_n, bad) => {
    terminals.set('t1', bad)
    pastIds.add(bad)
    const src = source()
    expect(src.resolve({ kind: 'live', terminalId: 't1' })).not.toHaveProperty('path')
    grown.add(bad)
    expect(src.resolve({ kind: 'live', terminalId: 't1' })).not.toHaveProperty('path')
    expect(src.resolve({ kind: 'past', id: bad })).toEqual(missing)
  })

  it('a file swapped for an outward link after it was cached is refused on the next page', async () => {
    const id = nextUuid()
    const path = placeTranscript(id)
    pastIds.add(id)
    const src = source()
    const svc = service(src)
    expect(src.resolve({ kind: 'past', id })).toMatchObject({ ok: true })
    expect(await svc.page({ kind: 'past', id })).toMatchObject({ ok: true })
    const target = join(outside, `${id}.jsonl`)
    writeFileSync(target, conversation(id))
    rmSync(path)
    symlinkSync(target, path)
    expect(src.resolve({ kind: 'past', id })).toEqual(missing)
    expect(await svc.page({ kind: 'past', id })).toMatchObject(missing)
  })

  it('a terminal with no session, or a Past id the store does not hold → session_not_found', () => {
    const src = source()
    const notFound = { ok: false, status: 404, code: 'session_not_found' }
    expect(src.resolve({ kind: 'live', terminalId: 'nope' })).toEqual(notFound)
    expect(src.resolve({ kind: 'past', id: nextUuid() })).toEqual(notFound)
  })
})

describe('I24: a live target before and after its transcript grew', () => {
  it.each([{ kind: 'missing' as const }, { kind: 'unknown' as const }])(
    'lookup $kind after the transcript grew → transcript_missing, code=chat_transcript_missing',
    (location) => {
      const id = nextUuid()
      terminals.set('t1', id)
      grown.add(id)
      expect(source(() => location).resolve({ kind: 'live', terminalId: 't1' })).toEqual(missing)
      expect(logs.filter((l) => l.includes('code=chat_transcript_missing'))).toHaveLength(1)
    }
  )

  it.each([{ kind: 'missing' as const }, { kind: 'unknown' as const }])(
    'lookup $kind before it grew (no file yet, or a hook named a path not written yet) → an empty page, no log',
    (location) => {
      const id = nextUuid()
      terminals.set('t1', id)
      expect(source(() => location).resolve({ kind: 'live', terminalId: 't1' })).toEqual({
        ok: true,
        sessionId: id,
        empty: true
      })
      expect(logs).toEqual([])
    }
  )

  it('the service answers an empty page for a live session that has not grown', async () => {
    const id = nextUuid()
    terminals.set('t1', id)
    const out = await service(source(() => ({ kind: 'missing' }))).page({
      kind: 'live',
      terminalId: 't1'
    })
    expect(out).toEqual({
      ok: true,
      body: { sessionId: id, items: [], earlier: null, gap: false }
    })
    expect(logs).toEqual([])
  })
})
