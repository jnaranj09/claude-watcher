---
flow: scripted-send
checked: 2026-12-21 — added the API door (`POST /v1/sessions/{id}/messages`, same adapter and core, the refusal code mapped to 403, 404 or 409) and the quit's dispose of the core; earlier, added the MCP door: `/mcp/sessions` with `send_to_session` for a `Can send to sessions` launch (its own tokens, minted at spawn from the launch's `canSend`), the caller's own session refused before the core, and the ONE core built once in `sendWiring.ts` behind a session id → terminal adapter, reading the screen through the terminal manager; earlier, added the guarded send core (two phases: paste into an empty box, Enter only on exactly the sent text); a throwing dependency settles the send with no further write, and a box still empty at the deadline is left alone (`send_left_in_box`). Partial: the request shape, the text rule, the reader, the writer, the recorder, the guarded send and both doors are built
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
---

# Scripted send: one line into a scripted card

A send carries one line of text. The shape refuses anything that is not one plain line before any
card is looked at, and a refusal names the rule's code, never the text (ADR 0005). Before it
pastes, the send reads claude's input box off the terminal's screen mirror: only a visibly empty
box takes a send. A send writes to the pty past the input observer, so its Enter never answers a
permission prompt; what does reach the observer is noted, by time only, as the operator writing
(a lone focus report is not). The guarded send checks the card (scripted, a tested claude, a free
status, no question open, no operator key in the last 500 ms), pastes only into an empty box, then
polls the screen and presses Enter only when the box shows exactly the sent text and the operator
has typed nothing since the paste; otherwise it clears its own text (Ctrl+U) only when the last read
showed exactly that text, else leaves the box alone, and answers a refusal code.

The MCP door: a session launched with `Can send to sessions` gets its own bearer token and the
`send_to_session` tool at spawn. The tool checks its arguments (the same text rule), refuses the
caller's own session, and hands the target's session id to main's adapter, which finds the
terminal the session runs in and calls the one guarded send. The answer reaches the calling agent
as `Sent.` or `Not sent: <code>. <line>.`, never the text.

The API door: `sessions.send` takes the session id from the path and the strict `{ text }` body,
hands both to the same adapter and checks nothing about the card itself. It answers 202
`{ sent: true }`, or the code alone: 404 `session_not_found`, 403 `session_not_scripted`, 409 for
every other refusal. On quit the app disposes the core before the terminals are stopped, so a send
in flight writes nothing more.

```mermaid
flowchart LR
  spawn[Can send spawn] --> tool[send_to_session]
  tool --> rule
  tool --> adapter[session to terminal]
  adapter --> guard
  body[send request body] --> rule[text rule]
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
