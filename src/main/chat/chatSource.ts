// Which file a Chat target reads (spec 2026-12-16 "Main", `chatSource.ts`; ADR 0003 decision 2;
// T-P15, I6, I24). A target names a terminal (live) or a Past record id; main resolves the session
// id itself and finds `<sessionId>.jsonl` by that id only (`locateTranscript`). A path from a hook
// body or a Past record is never opened, and this folder never reads `transcript_path`.
//
// Every resolve re-checks the real path: it must be exactly
// `<real projects folder>/<one folder>/<sessionId>.jsonl`, so a `.jsonl` that is (or became) a link
// pointing elsewhere is refused (`code=chat_path_refused`). The answer carries that real path, the
// one the reader opens. Found paths are cached by session id (`CHAT_PATH_CACHE_MAX`, all targets
// together); `forget` drops one (a removed session, a read that got ENOENT).
//
// No file yet (`missing` or `unknown`): Past → `transcript_missing`. Live: once the transcript grew
// (the interrupt tail read a byte of it, `hub.transcriptGrown`) → `transcript_missing` with
// `code=chat_transcript_missing`; before that → an empty page (claude writes the file on the first
// prompt; a hook can name the path before the file exists, E27).
//
// Logs carry a code and the session id at most (only a UUID one), never a path.
import { isAbsolute, relative, sep } from 'node:path'
import { CHAT_PATH_CACHE_MAX, type ChatTarget } from '../../shared/remote/chat'
import { CLAUDE_SESSION_ID_PATTERN } from '../../shared/schemas/pastSession'
import type { TranscriptLocation } from '../pty/claudeTranscript'
import { createLru } from './lru'

export interface ChatSourceDeps {
  /** `<configDir>/projects`, as main knows it (not yet real-pathed). */
  projectsDir: string
  /** Throws when the path does not resolve (`fs.realpathSync`). */
  realpath(p: string): string
  locate(id: string): TranscriptLocation
  hub: { sessionIdForTerminal(t: string): string | null; transcriptGrown(id: string): boolean }
  past: { has(id: string): boolean }
  log(line: string): void
}

export type ChatSourceRefusal = {
  ok: false
  status: 404 | 409
  code: 'session_not_found' | 'transcript_missing'
}

export type ChatResolved =
  | { ok: true; sessionId: string; path: string }
  | { ok: true; sessionId: string; empty: true }
  | ChatSourceRefusal

export interface ChatSource {
  resolve(target: ChatTarget): ChatResolved
  forget(sessionId: string): void
  /** Entries in the found-path cache. */
  size(): number
}

const NOT_FOUND: ChatSourceRefusal = { ok: false, status: 404, code: 'session_not_found' }
const MISSING: ChatSourceRefusal = { ok: false, status: 409, code: 'transcript_missing' }

/** The log line for `code`; the session id only when it is a UUID (a forged id is never logged). */
export function chatLogLine(code: string, sessionId?: string): string {
  const id =
    sessionId !== undefined && CLAUDE_SESSION_ID_PATTERN.test(sessionId)
      ? ` session=${sessionId}`
      : ''
  return `[claude-watcher][chat] code=${code}${id}`
}

/** The real path, or null when it does not resolve. A throw here is the answer, not a failure. */
function tryRealpath(realpath: (p: string) => string, p: string): string | null {
  try {
    return realpath(p)
  } catch {
    return null // the caller re-locates or answers no file
  }
}

/** True when `real` is exactly `<realRoot>/<one folder>/<sessionId>.jsonl`. */
function insideProjects(realRoot: string, real: string, sessionId: string): boolean {
  const rel = relative(realRoot, real)
  if (rel === '' || isAbsolute(rel)) return false
  const parts = rel.split(sep)
  const [folder, file] = parts
  return (
    parts.length === 2 &&
    folder !== undefined &&
    folder !== '' &&
    folder !== '..' &&
    file === `${sessionId}.jsonl`
  )
}

type Checked = { kind: 'ok'; real: string } | { kind: 'refused' } | { kind: 'gone' }

export function createChatSource(deps: ChatSourceDeps): ChatSource {
  const paths = createLru<string, string>(CHAT_PATH_CACHE_MAX)

  function check(path: string, sessionId: string): Checked {
    const real = tryRealpath(deps.realpath, path)
    if (real === null) return { kind: 'gone' }
    const realRoot = tryRealpath(deps.realpath, deps.projectsDir)
    if (realRoot === null || !insideProjects(realRoot, real, sessionId)) return { kind: 'refused' }
    return { kind: 'ok', real }
  }

  /** The checked real path, `refused`, or `none` (no file found). */
  function find(sessionId: string): { real: string } | 'refused' | 'none' {
    const cached = paths.get(sessionId)
    if (cached !== undefined) {
      const c = check(cached, sessionId)
      if (c.kind === 'ok') return { real: c.real }
      paths.delete(sessionId)
      if (c.kind === 'refused') return 'refused'
    }
    const at = deps.locate(sessionId)
    if (at.kind !== 'found') return 'none'
    const c = check(at.path, sessionId)
    if (c.kind === 'refused') return 'refused'
    if (c.kind === 'gone') return 'none'
    paths.set(sessionId, at.path)
    return { real: c.real }
  }

  function fromSessionId(sessionId: string, live: boolean): ChatResolved {
    // A non-UUID id never becomes a path (locateTranscript refuses it too; checked here first).
    const found = CLAUDE_SESSION_ID_PATTERN.test(sessionId) ? find(sessionId) : 'none'
    if (found === 'refused') {
      deps.log(chatLogLine('chat_path_refused', sessionId))
      return MISSING
    }
    if (found !== 'none') return { ok: true, sessionId, path: found.real }
    if (!live) return MISSING
    if (!deps.hub.transcriptGrown(sessionId)) return { ok: true, sessionId, empty: true }
    deps.log(chatLogLine('chat_transcript_missing', sessionId))
    return MISSING
  }

  return {
    resolve: (target) => {
      if (target.kind === 'live') {
        const id = deps.hub.sessionIdForTerminal(target.terminalId)
        return id === null ? NOT_FOUND : fromSessionId(id, true)
      }
      return deps.past.has(target.id) ? fromSessionId(target.id, false) : NOT_FOUND
    },
    forget: (sessionId) => {
      paths.delete(sessionId)
    },
    size: () => paths.size()
  }
}
