// The backward line reader (spec 2026-12-16 "Main", `chatReader.ts`; I10). Reads a transcript
// backwards in `chunk`-byte reads from an exclusive end offset (the file's size at the start of the
// page, or a cursor's offset) and hands each complete line, newest first, with the byte offset of
// its start. Lazy: it reads only as far as its consumer pulls.
//
// - A line is complete when a newline ends it: the bytes after the last newline before `from` (a
//   line claude is still writing, or the tail of a line a forged offset cuts) are never handed over.
// - A line over `lineMax` bytes is never held: its bytes are dropped as they come, the reader skips
//   to its start and reports `{ offset, oversize: true }`.
// - At most `readMax` bytes in all, the skipped unterminated tail included. When the budget ends
//   inside an oversize line, that line is still reported, at the lowest offset read (its start is
//   at or before it; the adapter stops at an oversize line either way). When it ends inside a
//   normal line, the lines just end. The page service sizes the adapter's budget so that, except
//   for a newest page whose unterminated tail is several MiB, the adapter stops on its own budget
//   first (the exact guarantee: `chatPage.ts`, "Read budget").
// - A read that returns fewer bytes than asked (the file shrank under it) ends the lines.
import { open, stat } from 'node:fs/promises'
import type { ChatLine } from './chatAdapter'

/** The file access the chat service needs (the process edge; tests pass an in-memory one). */
export interface ChatFs {
  size(path: string): Promise<number>
  mtimeMs(path: string): Promise<number>
  read(path: string, position: number, length: number): Promise<Buffer>
}

export const nodeChatFs: ChatFs = {
  size: async (path) => (await stat(path)).size,
  mtimeMs: async (path) => (await stat(path)).mtimeMs,
  read: async (path, position, length) => {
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

export interface ReadOpts {
  chunk: number
  lineMax: number
  readMax: number
}

/** The line being put together, back to front. */
class LineParts {
  private pieces: Buffer[] = []
  private held = 0
  /** False until the first newline: the bytes after it are not a complete line. */
  started = false
  oversize = false

  constructor(private readonly lineMax: number) {}

  take(seg: Buffer): void {
    if (!this.started || this.oversize || seg.length === 0) return
    if (this.held + seg.length > this.lineMax) {
      this.oversize = true
      this.pieces = []
      return
    }
    this.pieces.unshift(seg)
    this.held += seg.length
  }

  /** The line that starts at `offset`; then start the next (older) one. */
  emit(offset: number): ChatLine {
    const line: ChatLine = this.oversize
      ? { offset, oversize: true }
      : { offset, text: Buffer.concat(this.pieces).toString('utf8') }
    this.reset()
    return line
  }

  reset(): void {
    this.pieces = []
    this.held = 0
    this.oversize = false
    this.started = true
  }
}

/** The complete lines in `buf` (read at `start`), newest first; the rest goes into `parts`. */
function* splitChunk(buf: Buffer, start: number, parts: LineParts): Generator<ChatLine> {
  let idx = buf.length
  while (idx > 0) {
    const nl = buf.lastIndexOf(0x0a, idx - 1)
    if (nl < 0) break
    parts.take(buf.subarray(nl + 1, idx))
    if (parts.started) yield parts.emit(start + nl + 1)
    else parts.reset()
    idx = nl
  }
  parts.take(buf.subarray(0, idx))
}

export async function* readBackward(
  fs: ChatFs,
  path: string,
  from: number,
  opts: ReadOpts
): AsyncIterable<ChatLine> {
  const parts = new LineParts(opts.lineMax)
  let pos = Math.max(0, from)
  let budget = opts.readMax
  while (pos > 0 && budget > 0) {
    const len = Math.min(opts.chunk, pos, budget)
    const start = pos - len
    const buf = await fs.read(path, start, len)
    if (buf.length !== len) return
    budget -= len
    pos = start
    yield* splitChunk(buf, start, parts)
  }
  // The file's first line, or an oversize line the budget cut (reported at the lowest offset read).
  if (parts.started && (pos === 0 || parts.oversize)) yield parts.emit(pos)
}
