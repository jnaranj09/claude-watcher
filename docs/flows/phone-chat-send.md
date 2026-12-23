---
flow: phone-chat-send
checked: 2026-12-23 — the status row and the Terminal buttons are gone, `Stop` and `Send` sit in the box, and a sent text leaves the box at the tap and waits as a pending bubble (ADR 0007, spec F23); main's side is unchanged
covers:
  - mobile/src/chat/ChatLayer.tsx
  - mobile/src/chat/ChatInput.tsx
  - mobile/src/chat/ChatNotice.tsx
  - mobile/src/chat/StopButton.tsx
  - mobile/src/chat/ChatTail.tsx
  - mobile/src/chat/PendingBubble.tsx
  - mobile/src/chat/chatTail.ts
  - mobile/src/chat/queuedText.ts
  - mobile/src/ui/MessageBox.tsx
  - mobile/src/ui/ActionButton.tsx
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

The Chat layer lies over the live terminal: the conversation (`phone-chat.md`) with its tail, Stop's
notice, and the message box with `Stop` and `Send` inside. Chat sends no `input` frame: it has two rpcs
(`phone-rpc.md`), and main decides both at the moment it writes. The keyboard of Chat takes room inside
the layer only, so the terminal under it, and so the pty, keeps its size.

A tap on `Send` moves the text from the box to a pending bubble: `Sending`, then no label or `Queued`
(only when the newest page's `queued` has the text, outer spaces aside: claude trims it). It ends when the conversation shows the message.
A refusal says `Not sent`, with its reason and `Try again`; no answer says
`No answer. It may have arrived.`; a tap on either puts the text back in the box. The phone never sends
again by itself, and a snapshot without the terminal drops the list: the terminal is gone.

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
  store --> tail[ChatTail]
  tail --> bubble[PendingBubble]
  bubble --> store
  bubble --> lines[words per code]
  button --> notice
  button --> lines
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
| box     | the box with `Stop` and `Send`; why a text cannot go from Chat        | `mobile/src/chat/ChatInput.tsx:ChatInput`              |
| button  | `Stop` while `Working`; deaf for 600 ms as it appears, busy up to 2 s | `mobile/src/chat/StopButton.tsx:StopButton`            |
| notice  | what a Stop says: a failure, or the next-message line                 | `mobile/src/chat/ChatNotice.tsx:useChatNotice`         |
| store   | per terminal, the box's text and the pending messages; in memory only | `mobile/src/chat/chatInputStore.ts:useChatInputStore`  |
| tail    | what stands after the last item: bubbles and claude's dots            | `mobile/src/chat/ChatTail.tsx:ChatTail`                |
| bubble  | one pending message, its state, its reason and `Try again`            | `mobile/src/chat/PendingBubble.tsx:PendingBubble`      |
| send    | strict body, then the phone's door                                    | `src/main/remote/commands/chatSend.ts:chatSendCommand` |
| stoprpc | strict body, then Stop                                                | `src/main/remote/commands/chatStop.ts:chatStopCommand` |
| lines   | the reason for each refusal code; none when `Try again` says enough   | `mobile/src/chat/chatInputLines.ts:sendReason`         |
| wiring  | the one send core and Stop, on the same cards and terminals           | `src/main/send/sendWiring.ts:createSendWiring`         |
| fits    | `input_no_room` when the box could not be drawn in full with the text | `src/main/send/roomCheck.ts:fitsOnScreen`              |
| core    | checks, paste, Enter only on exactly the text                         | `src/main/send/guardedSend.ts:createGuardedSend`       |
| turn    | one Esc down the operator's input path, or a refusal code             | `src/main/send/stopTurn.ts:createStopTurn`             |
