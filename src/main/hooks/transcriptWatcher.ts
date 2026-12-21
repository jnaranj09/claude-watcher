// Transcript watcher — the incremental JSONL tailer behind the two hook-invisible signals.
//
// Claude Code appends one JSON object per line to the transcript named by every hook
// payload's `transcript_path`. This module tails those files and hands each new line to
// `transcriptSignal`, which extracts the two facts no hook reports: the turn was
// interrupted, and a background task finished. It also reports, with no content, that a file
// GREW (`onGrow`: once per drain that read bytes, and once at attach when the file already has
// bytes), which the phone's Chat view uses as its change signal (spec 2026-12-16 D32).
//
// THE FOUR THINGS THAT MAKE THIS SAFE:
//
//   1. START AT THE END. A transcript already holds the whole conversation, usually
//      including OLD interrupts. Replaying history on attach would instantly flip a
//      healthy working session to idle, so the initial offset is the file's CURRENT size.
//   2. ONLY COMPLETE LINES. Appends can land mid-line. A trailing fragment is buffered
//      until its newline arrives rather than being parsed as truncated JSON.
//   3. NEVER THROW, NEVER LOG. Every read, parse and callback is guarded. A transcript
//      line is the most sensitive input in the app — it holds the operator's entire
//      conversation — so nothing here is ever logged: not a value, not a parse error, not
//      the path (which embeds the project directory). A bad line is dropped in silence.
//   4. A POLL BESIDE THE WATCH. `fs.watch` is the fast path (inotify fires on append,
//      which is what makes the interrupt feel instant). It is not reliable everywhere —
//      it misses events on some filesystems and cannot see a file that does not exist
//      yet — so a low-frequency poll runs alongside it as a floor. Both funnel into the
//      same idempotent drain, so a doubled notification costs one wasted read.
//
// [.claude/rules/zod-boundaries.md; .claude/rules/state.md]

import { watch, statSync, type FSWatcher } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { transcriptSignal, type TranscriptSignalResult } from './transcriptSignal'

/** Poll interval (ms) backing up `fs.watch`. Slow on purpose: it is a floor for the rare
 *  missed inotify event, not the mechanism — the watch is what makes this feel instant. */
export const TRANSCRIPT_POLL_MS = 2000

/** The most one read takes, and the longest partial line held. The transcript path comes from a
 *  hook payload (outside input), so a hostile or huge file must not make main allocate its size. */
export const TRANSCRIPT_MAX_DRAIN_BYTES = 1024 * 1024

interface WatchEntry {
  path: string
  /** Bytes already consumed. Starts at the file's size on attach (rule 1). */
  offset: number
  /** A trailing partial line awaiting its newline (rule 2). */
  partial: string
  /** The held line passed `TRANSCRIPT_MAX_DRAIN_BYTES`: drop text up to the next newline. */
  skipLine: boolean
  /** Keeps a UTF-8 character split across two chunks whole. */
  decoder: StringDecoder
  watcher?: FSWatcher
  /** Guards against two drains overlapping (watch + poll can fire together). */
  draining: boolean
  /** Set once the entry is torn down, so an in-flight drain stops emitting. */
  closed: boolean
}

export interface TranscriptWatcherOptions {
  /** Called for every signal found. Never called with session content. */
  onSignal: (sessionId: string, signal: TranscriptSignalResult) => void
  /** The file grew (spec 2026-12-16 D32): called once per drain that read at least one byte, and
   *  once at attach when the file already has bytes (the tail starts at the end, so a resumed
   *  session would otherwise look empty). Never per line, never with content. */
  onGrow?: (sessionId: string) => void
  /** Backup poll interval (ms). Tests pass a short one so the poll runs inside their
   *  settle window; production uses the default, `TRANSCRIPT_POLL_MS`. */
  pollMs?: number
}

export interface TranscriptWatcher {
  /** Start (or re-point) the tail for a session. Idempotent for the same path.
   *  Returns true only when this call ATTACHED a new tail, so the caller can log the
   *  attach once per session instead of on every hook event. */
  watch(sessionId: string, path: string): boolean
  /** Stop tailing one session. */
  unwatch(sessionId: string): void
  /** Stop everything — the owning window is going away. Idempotent. */
  dispose(): void
}

/** Run one consumer callback (`onSignal`, `onGrow`); rule 3: never throws, never logs. */
function callConsumer(call: () => void): void {
  try {
    call()
  } catch {
    /* a consumer fault must never take down the tail */
  }
}

export function createTranscriptWatcher(options: TranscriptWatcherOptions): TranscriptWatcher {
  const { onSignal, onGrow } = options
  const entries = new Map<string, WatchEntry>()
  let poll: ReturnType<typeof setInterval> | undefined

  /** Read everything appended since `offset`, one bounded chunk at a time, and emit any
   *  signals found. The path comes from a hook payload, so the file may be huge: no read and no
   *  held partial line is ever larger than `TRANSCRIPT_MAX_DRAIN_BYTES`. */
  async function drain(sessionId: string, entry: WatchEntry): Promise<void> {
    if (entry.draining || entry.closed) return
    entry.draining = true
    try {
      const info = await stat(entry.path)
      // A shorter file means it was replaced/truncated — resync rather than read garbage.
      if (info.size < entry.offset) {
        entry.offset = 0
        entry.partial = ''
        entry.skipLine = false
        entry.decoder = new StringDecoder('utf8')
      }
      if (info.size === entry.offset) return

      const handle = await open(entry.path, 'r')
      let grew = false
      try {
        const buffer = Buffer.allocUnsafe(
          Math.min(info.size - entry.offset, TRANSCRIPT_MAX_DRAIN_BYTES)
        )
        while (entry.offset < info.size && !entry.closed) {
          const length = Math.min(info.size - entry.offset, buffer.length)
          const { bytesRead } = await handle.read(buffer, 0, length, entry.offset)
          if (bytesRead === 0) return
          entry.offset += bytesRead
          grew = true
          emitLines(sessionId, entry, entry.decoder.write(buffer.subarray(0, bytesRead)))
        }
      } finally {
        await handle.close()
        // Once per drain that read bytes, never per line (D32).
        if (grew) reportGrow(sessionId, entry)
      }
    } catch {
      // Missing file, permission error, races — all non-fatal. The poll retries.
    } finally {
      entry.draining = false
    }
  }

  /** Split a chunk into complete lines (rule 2) and emit their signals (rule 3). A line longer
   *  than the cap is dropped whole: its head is let go and the rest is skipped to its newline. */
  function emitLines(sessionId: string, entry: WatchEntry, chunk: string): void {
    let text = entry.partial + chunk
    entry.partial = ''
    if (entry.skipLine) {
      const end = text.indexOf('\n')
      if (end === -1) return
      text = text.slice(end + 1)
      entry.skipLine = false
    }
    const lines = text.split('\n')
    // The final element is whatever follows the last newline — hold it back (rule 2).
    const rest = lines.pop() ?? ''
    if (rest.length > TRANSCRIPT_MAX_DRAIN_BYTES) entry.skipLine = true
    else entry.partial = rest

    for (const line of lines) {
      if (entry.closed) return
      if (line.trim().length === 0) continue
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        continue // not JSON → drop in silence (rule 3)
      }
      const signal = transcriptSignal(parsed)
      if (signal !== null) callConsumer(() => onSignal(sessionId, signal))
    }
  }

  /** Report growth to the optional `onGrow`. */
  function reportGrow(sessionId: string, entry: WatchEntry): void {
    if (onGrow === undefined || entry.closed) return
    callConsumer(() => onGrow(sessionId))
  }

  function scheduleDrain(sessionId: string, entry: WatchEntry): void {
    void drain(sessionId, entry)
  }

  /** Attach `fs.watch` to the file, falling back to its DIRECTORY when the file does not
   *  exist yet (claude creates the transcript slightly after the session starts). */
  function attach(sessionId: string, entry: WatchEntry): void {
    const onChange = (): void => scheduleDrain(sessionId, entry)
    try {
      entry.watcher = watch(entry.path, onChange)
    } catch {
      try {
        entry.watcher = watch(dirname(entry.path), onChange)
      } catch {
        /* no watch available — the poll alone carries it (rule 4) */
      }
    }
    entry.watcher?.on('error', () => {
      entry.watcher?.close()
      delete entry.watcher
    })
  }

  function ensurePoll(): void {
    if (poll !== undefined) return
    poll = setInterval(() => {
      for (const [sessionId, entry] of entries) {
        // A file that appeared after attach needs its watch upgraded from the directory.
        if (entry.watcher === undefined) attach(sessionId, entry)
        scheduleDrain(sessionId, entry)
      }
    }, options.pollMs ?? TRANSCRIPT_POLL_MS)
    poll.unref?.()
  }

  function teardown(entry: WatchEntry): void {
    entry.closed = true
    try {
      entry.watcher?.close()
    } catch {
      /* the watcher is already closed; teardown only needs it gone */
    }
    delete entry.watcher
  }

  return {
    watch(sessionId, path) {
      const existing = entries.get(sessionId)
      if (existing !== undefined) {
        if (existing.path === path) return false // idempotent — no double-report
        teardown(existing)
      }
      // Seek to the end SYNCHRONOUSLY, before this call returns. Doing it asynchronously
      // races the very first append: the stat would land after the write and the initial
      // offset would swallow the line we were waiting for.
      let startOffset = 0
      try {
        startOffset = statSync(path).size // rule 1 — never replay history
      } catch {
        /* not created yet → 0 is correct, there is nothing to skip */
      }
      const entry: WatchEntry = {
        path,
        offset: startOffset,
        partial: '',
        skipLine: false,
        decoder: new StringDecoder('utf8'),
        draining: false,
        closed: false
      }
      entries.set(sessionId, entry)
      attach(sessionId, entry)
      ensurePoll()
      // Rule 1 skips the bytes already there; they still mean the file has grown (G9).
      if (startOffset > 0) reportGrow(sessionId, entry)
      return true
    },

    unwatch(sessionId) {
      const entry = entries.get(sessionId)
      if (entry === undefined) return
      teardown(entry)
      entries.delete(sessionId)
    },

    dispose() {
      for (const entry of entries.values()) teardown(entry)
      entries.clear()
      if (poll !== undefined) {
        clearInterval(poll)
        poll = undefined
      }
    }
  }
}
