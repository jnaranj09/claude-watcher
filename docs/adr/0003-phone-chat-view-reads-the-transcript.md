# 0003 — Phone Chat view: main reads claude's transcript, and the phone pulls pages by id

Status: accepted (2026-12-17, owner approved the F17 spec)

## Context

The owner wants a Chat view on the paired phone that becomes the main screen for basic work:
read Claude's answers as formatted markdown and copy a whole message or one code block
(F17), then send a prompt and stop a turn (F18), then answer permissions and simple questions
(F19). The terminal stays the engine and stays one tap away. This ADR covers F17's read path.

Today:

- Copying from the terminal is lossy. Claude Code draws its UI as a character grid: it wraps,
  pads and draws boxes before the bytes reach xterm.js, so the markdown is gone from the screen.
- Claude's transcript (`<configDir>/projects/<encoded cwd>/<sessionId>.jsonl`) holds the exact
  markdown. One line per content block (`thinking`, `text`, `tool_use`); blocks of one API reply
  share `message.id`; every line names its parent (`parentUuid`). A rewind or an edited prompt
  makes a branch: two prompts share one parent (23 in the last 300 local transcripts). Subagent
  work lives in separate `subagents/` files. `/clear` starts a new file.
- Main already reads the transcript twice: the interrupt tail (`hooks/transcriptWatcher.ts`, starts
  at the end, one job) and memory's forward reader (`memory/extract/transcriptReader.ts`). Both
  drop a bad line with no log, and that quiet-drop list may only shrink (maintainability rule 6).
- A session's transcript path arrives in hook POST bodies (`transcript_path`) and is kept on Past
  session records (`transcriptPath`). That body is outside input: only the session's channel token
  holder can send it (T-D13), but the path itself is unchecked.
- The phone talks over one WebSocket: `rpc` → `rpc.result`, plus main → phone pushes
  (`state.delta`, `tags`, `past.changed`). Versions match exactly (`PROTOCOL_VERSION` 6).
- Rejected on the way (brainstorm 2026-12-16): a richer terminal (DomTerm and others still get the
  same grid), buttons inside claude's TUI through a Claude Code mod (clickable only in claude's
  fullscreen mode, which the app does not use), and a headless chat channel (ACP or the Agent
  SDK: it drops the TUI the desktop and phone share and bypasses the hook engine).

## Decision

1. **The transcript is the only source.** Main builds the Chat view from claude's `.jsonl`, never
   from the screen. Main is the only reader; the phone never sees a path.
2. **Main finds the file by session id only, and uses no path it was given.** Main looks the id
   up under `<configDir>/projects/*` (the lookup `pty/claudeTranscript.ts` already does) and
   checks that the found file's real path is `<real projects dir>/<one folder>/<sessionId>.jsonl`.
   A path from a hook body or a Past record is never opened. Anything else answers
   `transcript_missing`. This keeps a forged hook body from turning the Chat view into a reader
   of any file on the disk.
3. **A versioned adapter turns lines into chat items.** One module owns the transcript shape
   (`CHAT_ADAPTER_VERSION`) and yields `ChatItem`s: a prompt, a slash command (name only), Claude's text (typed blocks plus the
   raw markdown for Copy), a folded tool group (tool names and count), an interrupted marker, an
   API error, and a compaction marker. It follows the **current branch** (across a compaction through the boundary's
   `logicalParentUuid`): from the newest line
   back through `parentUuid`. Lines it does not know are skipped and **counted**: each page logs
   `code=chat_lines_skipped count=<n>` (a number, never a value), so the quiet-drop list does not
   grow.
4. **The phone pulls pages; main only says "changed".**
   - rpc `chat.page` takes a target, `{ kind: 'live', terminalId }` or `{ kind: 'past', id }`
     (a Past record id, resolved by main as `past.open` does), and an optional `before` cursor
     (absent: the newest page). It answers `{ sessionId, items, earlier, gap }`. The phone knows
     a live session by its terminal id, which does not change on `/clear`.
   - push `chat.changed { terminalId }` goes out when a live session's transcript grows: the
     first change of a quiet period at once, then at most one more per 250 ms window (the
     `past.changed` pattern). The phone pulls the newest page only for the terminal it shows.
   - There is no "after" cursor: the phone always pulls the newest page and merges it by item id,
     which also drops items a rewind left.
   - `/clear` rebinds the terminal to a new session id and file. The phone sees the new id in the
     board's `state.delta` and pulls the newest page; the answer's new `sessionId` replaces all it
     held. (The phone wire has no `session.rebound`; that is the localhost API's SSE.)
5. **Reads are bounded.** A page reads the file backwards in fixed chunks, with a byte cap per page
   and a cap per item; an item over its cap is cut for display and marked, and a cut answer's Copy gets the
   whole text from a follow-up rpc. A transcript of any size (87 MB seen locally) costs one capped
   read per page.
6. **`PROTOCOL_VERSION` goes to 7.**

## Consequences

- **Idempotency.** Every new rpc only reads. A repeated `chat.page` with the same cursor answers
  the same items (or newer ones, never different old ones). A `chat.changed` sent twice costs one
  extra page pull.
- **Compatibility.** Exact-match versions: a v6 phone and a v7 desktop (or the reverse) refuse each
  other with `version_mismatch`, and the phone's update page names the side to update. No stored
  file changes. The transcript is not a public format: the adapter version, skip-and-count, and the
  existing claude version floor contain a format change; a new shape shows fewer items, never a
  crash or a wrong one.
- **Truth.** The view updates once per transcript line (a whole text block), not per token; the
  status row comes from the hooks, so "Working" is still live. A branch the operator rewound away
  from never shows.
- **Security.** The phone is the one paired device (Tailscale address, device token, `Origin`
  403). It already receives the terminal output of every session, so the Chat view sends no new
  class of data. New exposure: a file read driven by outside input, closed by decision 2. Text
  from the transcript is never logged (path and code only). It reaches the phone as typed blocks,
  never HTML (ADR 0004). A threat-model row covers `chat.page`'s target and cursor.
- **Performance.** A backwards chunked read per page; no file is read whole. The existing
  interrupt tail keeps its own job; the change signal for `chat.changed` comes from the same watch.
- **Later work rests on this.** F18 (guarded send) and F19 (answer buttons) add inputs, not
  another read path. The desktop Chat view reuses the adapter and the blocks.
