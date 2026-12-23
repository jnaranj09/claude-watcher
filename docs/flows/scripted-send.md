---
flow: scripted-send
checked: 2026-12-23 — `inputLine.ts`: a comment only (the Chat's activity watch uses `findBox` too, `phone-chat-activity.md`); the send flow is unchanged; earlier (2026-12-22), the send flow is unchanged: a refusal for an id no card holds logs no id, the reader also exports `isAgentView` for Stop, and the adapter's Stop is an overload; earlier, a comment only (what refuses when main loses track of an open question menu); earlier, the core has a second door, the phone's `chat.send` (ADR 0006): any card, two more statuses, a room check in front, one more refusal (`input_no_room`); the reader takes the named top border and reads a subagent's view as absent; earlier, the first send re-checks the claude version (the launch gate's answer has no known age); earlier, 2026-12-21 residual round: the version refresh runs the non-blocking probe (`readAsync`, one at a time, cancelled by `dispose`) and the doc says from when its 10 minutes count; earlier, final review: the quit's dispose of the core moved into `lifecycle/quitFirstStep.ts` (same order: dispose, then the extractor), the claude version is read again on a timer once it is 10 minutes old, a refusal of the text is `invalid_request`, and a settling send answers its caller before its timer or log runs; earlier, completed: both doors, actors in time order, the two phases and every refusal code; earlier, added the API door (`POST /v1/sessions/{id}/messages`, same adapter and core, the refusal code mapped to 403, 404 or 409) and the quit's dispose of the core; earlier, added the MCP door: `/mcp/sessions` with `send_to_session` for a `Can send to sessions` launch (its own tokens, minted at spawn from the launch's `canSend`), the caller's own session refused before the core, and the ONE core built once in `sendWiring.ts` behind a session id → terminal adapter, reading the screen through the terminal manager; earlier, added the guarded send core (two phases: paste into an empty box, Enter only on exactly the sent text); a throwing dependency settles the send with no further write, and a box still empty at the deadline is left alone (`send_left_in_box`)
covers:
  - src/shared/schemas/send.ts
  - src/main/send/inputLine.ts
  - src/main/send/screenRead.ts
  - src/main/send/constants.ts
  - src/main/pty/operatorInput.ts
  - src/main/send/guardedSend.ts
  - src/main/send/sendWiring.ts
  - src/main/send/sessionsTools.ts
  - src/main/send/sessionsMcp.ts
  - src/main/send/sessionsLaunch.ts
  - src/main/api/commands/sessionsSend.ts
  - src/main/send/roomCheck.ts
  - src/main/lifecycle/quitFirstStep.ts
---

# Guarded send: one line into a card

A send carries one line of text into a card: from a program only into one the operator marked
`Scripted` (ADR 0005), from the paired phone into any card (ADR 0006; its screens and its Stop are
in `phone-chat-send.md`). In time
order: caller → door → the one core (`src/main/send/sendWiring.ts`) → the terminal's screen mirror
(`readScreen`) → the pty writer (`writeSend`) → claude.

## 1. Caller and door

- **HTTP:** `sessions.send` takes the session id from the path and the strict `{ text }` body and
  checks nothing about the card itself. It answers 202 `{ sent: true }`, or the code alone.
- **MCP:** a session launched with `Can send to sessions` gets its own bearer token and the
  `send_to_session` tool at spawn. The tool checks its arguments, refuses the caller's own session,
  and answers `Sent.` or `Not sent: <code>. <line>.`, never the text.

- **Phone:** `chat.send` takes a terminal id and the text. It goes through the `operator` door,
  after the room check: a text the screen cannot show in full is `input_no_room` and nothing is
  written.

All three check the text against the same rule first (one plain line, 1 to 500 characters; a refusal
is `invalid_request`, never the text). HTTP and MCP then hand the session id to one adapter, which
finds the terminal the session runs in and calls the one guarded send through its default,
`scripted` door.

## 2. The core, in two phases

Each screen read and the write it decides happen in one `readScreen` callback.

- **Before a read:** no send already in flight on this terminal, a live card, `Scripted` (not asked
  of the phone's door), a tested claude (major.minor), a free status with no question open (the
  phone's door also takes `Connecting` and `NeedsAttention`), no operator key in the last 500 ms.
  The claude version is the launch gate's answer, which it keeps for the run, so it may be days
  old: the first send starts a refresh through the non-blocking probe on a timer, and so does a
  send ten minutes after the last refresh answered (claude updates itself). No send waits for
  it; until it answers, sends use the last answer.
- **Phase 1, paste:** the card is checked again, then the text is pasted (bracketed) only into a
  visibly empty box: one row, the cursor right after the prompt.
- **Phase 2, confirm:** every 50 ms, for up to 1500 ms, the screen is read again. Enter is pressed
  only when the box shows exactly the sent text and the operator has typed nothing since the paste.
  A dialog, a suggestion list, a card that stopped being free, or the deadline ends the send with no
  Enter: Ctrl+U clears the box only when the last read showed exactly our text, else the box is left
  alone.

A send writes to the pty past the input observer (`writeSend`), so its Enter never counts as the
operator answering a permission prompt. What does reach the observer is noted, by time only, as the
operator writing (a lone focus report is not). A throw inside a send settles it with no further
write. On quit the app disposes the core before the terminals are stopped, so a send in flight
writes nothing more.

## Refusals

| code                   | when                                                                      | HTTP |
| ---------------------- | ------------------------------------------------------------------------- | ---- |
| `invalid_request`      | the text or body breaks the rule                                          | 400  |
| `cannot_send_to_self`  | MCP only: the target is the caller's own session                          | —    |
| `session_not_found`    | no terminal runs that session id                                          | 404  |
| `session_not_scripted` | API and MCP: the card was not launched as `Scripted`                      | 403  |
| `input_no_room`        | phone only: the text would not fit on the screen; nothing is written      | —    |
| `session_not_live`     | the card or terminal is gone, or the app is quitting                      | 409  |
| `claude_untested`      | the installed claude is untested, or its version cannot be read           | 409  |
| `input_not_ready`      | not a free status, a question or dialog is open, or no input box is drawn | 409  |
| `input_has_draft`      | the box already holds text                                                | 409  |
| `input_recent`         | the operator typed in the last 500 ms                                     | 409  |
| `send_in_progress`     | another send to this terminal is running                                  | 409  |
| `send_not_confirmed`   | stopped before Enter; our text was cleared, nothing is left               | 409  |
| `send_left_in_box`     | stopped before Enter; the text may still be, or later appear, in the box  | 409  |

`claude_untested` and `send_left_in_box` are not to be retried.

```mermaid
flowchart LR
  spawn[Can send spawn] --> tool[send_to_session]
  tool --> rule
  tool --> adapter[session to terminal]
  adapter --> guard
  body[send request body] --> rule[text rule]
  phone[chat.send rpc] --> rule
  rule -->|phone| guard
  body --> api[sessions.send]
  api --> adapter
  screen[mirror screen] --> reader[input-line reader]
  reader --> guard[guarded send]
  recorder --> guard
  guard --> writer
  writer[send writer] --> pty[pty]
  input[desktop and phone input] --> recorder[operator-input recorder]
  input --> pty
```

| node     | what it does                                                                 | ref                                                         |
| -------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------- |
| spawn    | a token, config and the tool only for a launch that can send                 | `src/main/send/sessionsLaunch.ts:sessionsSpawnExtras`       |
| tool     | strict args, own session refused, one fixed line per refusal code            | `src/main/send/sessionsTools.ts:createSessionsTools`        |
| phone    | the phone's door, by terminal id, after the room check                       | `src/main/remote/commands/chatSend.ts:chatSendCommand`      |
| adapter  | session id to terminal via the hub; the one core, built once                 | `src/main/send/sendWiring.ts:createSendWiring`              |
| api      | maps the answer to 202, 403, 404 or 409                                      | `src/main/api/commands/sessionsSend.ts:sessionsSendCommand` |
| body     | strict `{ text }`, nothing else rides it                                     | `src/shared/schemas/send.ts:SessionsSendBodySchema`         |
| rule     | 1 to 500 characters, one line, no shell mode                                 | `src/shared/schemas/send.ts:SendTextSchema`                 |
| screen   | the viewport as cells (character, dim), the cursor, hidden or not            | `src/main/send/screenRead.ts:ScreenRead`                    |
| reader   | the lowest box: empty, draft, dialog (markers in the 8 rows above) or absent | `src/main/send/inputLine.ts:readInputLine`                  |
| guard    | checks, pastes into an empty box, Enter only on exactly our text             | `src/main/send/guardedSend.ts:createGuardedSend`            |
| writer   | writes to the pty without the input observer                                 | `src/main/pty/terminalManager.ts:createTerminalManager`     |
| pty      | the card's claude                                                            | `src/main/pty/ptyFactory.ts:createPty`                      |
| input    | the observers every typed key goes through                                   | `src/main/ipc/terminalEvents.ts:terminalInputHooks`         |
| recorder | when the operator last typed, per terminal; forgotten when it ends           | `src/main/pty/operatorInput.ts:createOperatorInput`         |
