// Transcript fixtures for the locked F17 chat tests (spec 2026-12-16 phone chat view, I1–I27).
// Every fixture transcript is GENERATED here: no real transcript text, no home path, no personal
// data. Each maker returns `{ line, uuid }` (one JSON line, no newline) and takes the line's
// `parentUuid`, in the shapes claude writes today (spec "Existing system", "Transcript shape":
// `parentUuid` first, `uuid` after `message`).
//
// `linesBackward` feeds a transcript to the adapter the way the reader does (spec "Main",
// `chatReader.ts`): newest line first, each with the byte offset of its start, from an exclusive
// end offset (the file's size, or a cursor's offset), a line over `lineMax` reported as oversize
// and never handed over whole. `memoryFs` is an in-memory `ChatFs` that records every read.
//
// NOT a `.test.ts` on purpose (the `api/testSupport.ts` precedent): a test file is not importable
// from another test file. In `test/` so the source guards skip it. LOCKED with the tests
// (`docs/agent/invariants.lock`): a builder never edits this file; changing it is the owner's act.

/** The session id every line carries unless a test names another. */
const SESSION_ID = '0f170000-0000-4000-8000-000000000001'

let counter = 0
/** A fresh, well-formed v4-shaped uuid (a counter, so runs are repeatable). */
export function nextUuid(): string {
  counter += 1
  return `0f17${(counter >>> 16).toString(16).padStart(4, '0')}-${(counter & 0xffff)
    .toString(16)
    .padStart(4, '0')}-4000-8000-${counter.toString(16).padStart(12, '0')}`
}

export interface Built {
  line: string
  uuid: string
}

export interface LineOpts {
  parentUuid: string | null
  uuid?: string
  sessionId?: string
  isSidechain?: boolean
}

const STAMP = '2026-12-17T10:00:00.000Z'

function head(type: string, opts: LineOpts): Record<string, unknown> {
  return {
    parentUuid: opts.parentUuid,
    isSidechain: opts.isSidechain ?? false,
    userType: 'external',
    cwd: '/work/project',
    sessionId: opts.sessionId ?? SESSION_ID,
    version: '2.1.350',
    type
  }
}

function built(type: string, opts: LineOpts, body: Record<string, unknown>): Built {
  const uuid = opts.uuid ?? nextUuid()
  return {
    uuid,
    line: JSON.stringify({ ...head(type, opts), ...body, uuid, timestamp: STAMP })
  }
}

/** The operator's prompt as a plain string content. */
export function user(text: string, opts: LineOpts): Built {
  return built('user', opts, { message: { role: 'user', content: text } })
}

/** A user line with content blocks (`text`, `image`, `tool_result`, …). */
export function userBlocks(blocks: unknown[], opts: LineOpts): Built {
  return built('user', opts, { message: { role: 'user', content: blocks } })
}

/** One text block of Claude's (one line per content block, spec "Transcript shape"). */
export function assistantText(text: string, opts: LineOpts): Built {
  return assistantBlocks([{ type: 'text', text }], opts)
}

export function assistantBlocks(blocks: unknown[], opts: LineOpts): Built {
  return built('assistant', opts, {
    message: {
      id: 'msg_fixture',
      type: 'message',
      role: 'assistant',
      model: 'claude-fixture',
      content: blocks,
      stop_reason: null,
      usage: { input_tokens: 1, output_tokens: 1 }
    },
    requestId: 'req_fixture'
  })
}

/** One tool call (an assistant line with one `tool_use` block). */
export function toolUse(name: string, opts: LineOpts): Built {
  const uuid = opts.uuid ?? nextUuid()
  return assistantBlocks(
    [{ type: 'tool_use', id: `toolu_${uuid.slice(-12)}`, name, input: { command: 'x' } }],
    { ...opts, uuid }
  )
}

/** A tool result of `bytes` ASCII bytes of output (a user line, skipped and not counted). */
export function toolResult(bytes: number, opts: LineOpts): Built {
  const out = 'o'.repeat(bytes)
  const uuid = opts.uuid ?? nextUuid()
  return built(
    'user',
    { ...opts, uuid },
    {
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: `toolu_${uuid.slice(-12)}`, content: out }]
      },
      toolUseResult: { stdout: out, stderr: '', interrupted: false }
    }
  )
}

/** An `attachment` line (on the parent chain, skipped and not counted). */
export function attachment(opts: LineOpts): Built {
  return built('attachment', opts, {
    attachment: { type: 'hook_success', hookName: 'fixture', content: '' }
  })
}

/** The compaction boundary: `parentUuid` null, the walk goes on at `logicalParent` (D1). */
export function compactBoundary(
  logicalParent: string,
  opts: Omit<LineOpts, 'parentUuid'> = {}
): Built {
  return built(
    'system',
    { ...opts, parentUuid: null },
    {
      subtype: 'compact_boundary',
      content: 'Conversation compacted',
      isMeta: false,
      level: 'info',
      logicalParentUuid: logicalParent,
      compactMetadata: { trigger: 'auto', preTokens: 1 }
    }
  )
}

/** The `isCompactSummary` user line whose parent is the boundary (shown as `compacted`). */
export function compactSummary(opts: LineOpts): Built {
  return built('user', opts, {
    message: { role: 'user', content: 'This session is being continued from a fixture.' },
    isCompactSummary: true,
    isVisibleInTranscriptOnly: true
  })
}

/** An `isMeta` user line (skipped and not counted). */
export function meta(text: string, opts: LineOpts): Built {
  return built('user', opts, { message: { role: 'user', content: text }, isMeta: true })
}

/** A `system` line that is not the boundary (skipped and not counted). */
export function system(opts: LineOpts): Built {
  return built('system', opts, {
    subtype: 'turn_duration',
    durationMs: 1,
    isMeta: false,
    level: 'info'
  })
}

/** The interrupt marker claude writes (`transcriptSignal.ts` `INTERRUPT_MARKERS`). */
export function interrupt(opts: LineOpts, forToolUse = false): Built {
  const text = forToolUse
    ? '[Request interrupted by user for tool use]'
    : '[Request interrupted by user]'
  return userBlocks([{ type: 'text', text }], opts)
}

/** An API error line (`isApiErrorMessage`, shown as `apiError`). */
export function apiError(opts: LineOpts): Built {
  const b = assistantText('API Error: fixture', opts)
  const parsed = JSON.parse(b.line) as Record<string, unknown>
  return { uuid: b.uuid, line: JSON.stringify({ ...parsed, isApiErrorMessage: true }) }
}

/** A file-history line (no uuid; skipped and not counted). */
export function fileHistory(): Built {
  return {
    uuid: '',
    line: JSON.stringify({
      type: 'file-history-snapshot',
      messageId: nextUuid(),
      snapshot: { messageId: 'm', trackedFileBackups: {}, timestamp: STAMP },
      isSnapshotUpdate: false
    })
  }
}

/** A summary line (no uuid; skipped and not counted). */
export function summary(): Built {
  return {
    uuid: '',
    line: JSON.stringify({ type: 'summary', summary: 'fixture', leafUuid: nextUuid() })
  }
}

/** An entry of a `type` the adapter does not know (skipped and COUNTED). */
export function unknownType(opts: LineOpts): Built {
  return built('fixture-unknown-type', opts, { payload: 1 })
}

/** Each maker gets the previous line's uuid as its parent (the first gets null). */
export function chain(...makers: Array<(parentUuid: string | null) => Built>): Built[] {
  const out: Built[] = []
  let parent: string | null = null
  for (const make of makers) {
    const b = make(parent)
    out.push(b)
    parent = b.uuid
  }
  return out
}

/** The file: one line each, every line ends with a newline (claude appends `line\n`). */
export function transcriptOf(lines: readonly Built[]): string {
  return lines.map((b) => b.line).join('\n') + '\n'
}

/** The byte offset where `b`'s line starts in `text` (an item id's `<offset>`). */
function offsetOf(text: string, b: Built): number {
  const at = text.indexOf(b.line)
  if (at < 0) throw new Error('line not in transcript')
  return Buffer.byteLength(text.slice(0, at), 'utf8')
}

/** The item id of the item whose newest line is `b`: `<offset>:<uuid>`. */
export function itemIdOf(text: string, b: Built): string {
  return `${offsetOf(text, b)}:${b.uuid}`
}

/** The uuid in an item id (`<offset>:<uuid>` with an optional `:1`, R8). */
export function uuidOfItemId(id: string): string {
  return id.split(':')[1] ?? ''
}

/** What the reader hands the adapter: a complete line with its start offset, or an oversize one. */
export type FedLine = { offset: number; text: string } | { offset: number; oversize: true }

/** The lines of `text` that end at or before `from` (default: the file's size), newest first. A
 *  line longer than `lineMax` bytes is reported as oversize, never handed over. */
export async function* linesBackward(
  text: string,
  opts: { from?: number; lineMax: number }
): AsyncGenerator<FedLine> {
  const whole = Buffer.from(text, 'utf8')
  const from = opts.from ?? whole.length
  const found: FedLine[] = []
  let start = 0
  while (start < whole.length) {
    const nl = whole.indexOf(0x0a, start)
    const end = nl < 0 ? whole.length : nl
    const next = nl < 0 ? whole.length : nl + 1
    if (next > from) break
    const bytes = end - start
    found.push(
      bytes > opts.lineMax
        ? { offset: start, oversize: true }
        : { offset: start, text: whole.subarray(start, end).toString('utf8') }
    )
    start = next
  }
  for (let i = found.length - 1; i >= 0; i--) {
    const line = found[i]
    if (line !== undefined) yield line
  }
}

/** One read the in-memory fs answered. */
export interface FsRead {
  path: string
  position: number
  /** The bytes asked for. */
  length: number
  /** The bytes handed back (fewer at the end of the file). */
  got: number
}

/** An in-memory `ChatFs` (spec "Main"): `size`, `mtimeMs` and `read` over the given files, and the
 *  log of every read. A path it does not hold rejects with an ENOENT-shaped error. */
export function memoryFs(files: Map<string, Buffer>): {
  size(path: string): Promise<number>
  mtimeMs(path: string): Promise<number>
  read(path: string, position: number, length: number): Promise<Buffer>
  reads: FsRead[]
  bytesRead(): number
} {
  const reads: FsRead[] = []
  const get = (path: string): Buffer => {
    const b = files.get(path)
    if (b === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return b
  }
  return {
    reads,
    size: async (path) => get(path).length,
    mtimeMs: async (path) => {
      get(path)
      return 1_000
    },
    read: async (path, position, length) => {
      const b = get(path)
      const out = Buffer.from(b.subarray(Math.max(0, position), Math.max(0, position + length)))
      reads.push({ path, position, length, got: out.length })
      return out
    },
    bytesRead: () => reads.reduce((n, r) => n + r.got, 0)
  }
}

/** A clock that moves `step` ms forward on every read of it (I17: no wall clock). */
export function steppingClock(step: number): { now: () => number; set(step: number): void } {
  let t = 0
  let s = step
  return {
    now: () => {
      const at = t
      t += s
      return at
    },
    set: (next) => {
      s = next
    }
  }
}
