---
flow: phone-chat-send
checked: 2026-12-22 — the phone: `Stop` waits 600 ms after the card turns Working, the field's height is capped by the layer, and a send with no page loaded is judged by the first one: `Sent.` ends when its newest prompt or command is the message (node rows; diagram unchanged); Stop now writes its Esc only over claude's own input box (said in the intro; diagram unchanged); earlier, the box's text is also dropped when the terminal is gone; new: the phone's Chat Send and Stop (ADR 0006, spec F22)
covers:
  - mobile/src/chat/ChatLayer.tsx
  - mobile/src/chat/ChatInput.tsx
  - mobile/src/chat/ChatNotice.tsx
  - mobile/src/chat/StopButton.tsx
  - mobile/src/chat/chatInputStore.ts
  - mobile/src/chat/chatInputLines.ts
  - mobile/src/chat/useKeyboardRoom.ts
  - mobile/src/screens/useKeyboard.ts
  - src/shared/remote/chatInput.ts
  - src/main/remote/commands/chatSend.ts
  - src/main/remote/commands/chatStop.ts
  - src/main/send/roomCheck.ts
  - src/main/send/stopTurn.ts
---

# Phone chat: Send and Stop

The Chat layer lies over the live terminal: the conversation (`phone-chat.md`), one notice, the
status row with `Stop` beside it, and the message box. Chat sends no `input` frame: it has two rpcs
(`phone-rpc.md`), and main decides both at the moment it writes. The phone empties the box only on
an ok answer, keeps the text otherwise (a snapshot without the terminal drops it: the terminal is
gone) and never sends again by itself. The keyboard of Chat takes
room inside the layer only, so the terminal under it, and so the pty, keeps its size.

`chat.send` goes through the phone's door of the guarded send (`scripted-send.md`): any card, after
the room check. `chat.stop` writes one Esc, only into a `Working` card with no question open, claude's
own input box on screen with no list or dialog (no box, or the agent view's placeholder box, is
refused) and no operator write in the last 2 seconds.

```mermaid
flowchart LR
  layer[ChatLayer] --> room[keyboard room]
  layer --> box[ChatInput]
  layer --> button[StopButton]
  layer --> notice[ChatNotice]
  box --> store[chatInputStore]
  store --> send[chat.send rpc]
  button --> stoprpc[chat.stop rpc]
  store --> notice
  button --> notice
  notice --> lines[words per code]
  send --> wiring[send wiring]
  stoprpc --> wiring
  wiring --> fits[room check]
  wiring --> core[guarded send]
  wiring --> turn[stop turn]
```

| node    | what it does                                                          | ref                                                    |
| ------- | --------------------------------------------------------------------- | ------------------------------------------------------ |
| layer   | the opaque layer of Chat mode, top to bottom                          | `mobile/src/chat/ChatLayer.tsx:ChatLayer`              |
| room    | how much of the layer the keyboard covers, as padding inside it       | `mobile/src/chat/useKeyboardRoom.ts:useKeyboardRoom`   |
| box     | `Message` and `Send`; why a text cannot go from Chat                  | `mobile/src/chat/ChatInput.tsx:ChatInput`              |
| button  | `Stop` while `Working`; deaf for 600 ms as it appears, busy up to 2 s | `mobile/src/chat/StopButton.tsx:StopButton`            |
| notice  | the one result shown: a failure, `Sent.`, or the next-message line    | `mobile/src/chat/ChatNotice.tsx:useChatNotice`         |
| store   | per terminal, the text and where its Send stands; in memory only      | `mobile/src/chat/chatInputStore.ts:useChatInputStore`  |
| send    | strict body, then the phone's door                                    | `src/main/remote/commands/chatSend.ts:chatSendCommand` |
| stoprpc | strict body, then Stop                                                | `src/main/remote/commands/chatStop.ts:chatStopCommand` |
| lines   | the line for each refusal code, and whether it offers `Terminal`      | `mobile/src/chat/chatInputLines.ts:sendLine`           |
| wiring  | the one send core and Stop, on the same cards and terminals           | `src/main/send/sendWiring.ts:createSendWiring`         |
| fits    | `input_no_room` when the box could not be drawn in full with the text | `src/main/send/roomCheck.ts:fitsOnScreen`              |
| core    | checks, paste, Enter only on exactly the text                         | `src/main/send/guardedSend.ts:createGuardedSend`       |
| turn    | one Esc down the operator's input path, or a refusal code             | `src/main/send/stopTurn.ts:createStopTurn`             |
