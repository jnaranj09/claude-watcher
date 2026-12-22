---
flow: scripted-send
checked: 2026-12-21 — a lone focus report is no operator write (R23); same flow. Partial: the request shape, the text rule, the reader, the writer and the recorder are built; the doors, the guarded send and the card flags follow
covers:
  - src/shared/schemas/send.ts
  - src/main/send/inputLine.ts
  - src/main/send/screenRead.ts
  - src/main/send/constants.ts
  - src/main/pty/operatorInput.ts
---

# Scripted send: one line into a scripted card

A send carries one line of text. The shape refuses anything that is not one plain line before any
card is looked at, and a refusal names the rule's code, never the text (ADR 0005). Before it
pastes, the send reads claude's input box off the terminal's screen mirror: only a visibly empty
box takes a send. A send writes to the pty past the input observer, so its Enter never answers a
permission prompt; what does reach the observer is noted, by time only, as the operator writing
(a lone focus report is not).

```mermaid
flowchart LR
  body[send request body] --> rule[text rule]
  screen[mirror screen] --> reader[input-line reader]
  writer[send writer] --> pty[pty]
  input[desktop and phone input] --> recorder[operator-input recorder]
  input --> pty
```

| node     | what it does                                                                 | ref                                                     |
| -------- | ---------------------------------------------------------------------------- | ------------------------------------------------------- |
| body     | strict `{ text }`, nothing else rides it                                     | `src/shared/schemas/send.ts:SessionsSendBodySchema`     |
| rule     | 1 to 500 characters, one line, no shell mode                                 | `src/shared/schemas/send.ts:SendTextSchema`             |
| screen   | the viewport as cells (character, dim), the cursor, hidden or not            | `src/main/send/screenRead.ts:ScreenRead`                |
| reader   | the lowest box: empty, draft, dialog (markers in the 8 rows above) or absent | `src/main/send/inputLine.ts:readInputLine`              |
| writer   | writes to the pty without the input observer                                 | `src/main/pty/terminalManager.ts:createTerminalManager` |
| pty      | the card's claude                                                            | `src/main/pty/ptyFactory.ts:createPty`                  |
| input    | the observers every typed key goes through                                   | `src/main/ipc/terminalEvents.ts:terminalInputHooks`     |
| recorder | when the operator last typed, per terminal; forgotten when it ends           | `src/main/pty/operatorInput.ts:createOperatorInput`     |
