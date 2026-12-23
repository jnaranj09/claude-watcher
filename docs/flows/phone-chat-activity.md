---
flow: phone-chat-activity
checked: 2026-12-23 — `chatTail.ts` compares queued texts without outer spaces and the quiet line keeps its last word (`Text`'s `hug`); the activity flow is unchanged
covers:
  - src/main/chat/activityWatch.ts
  - src/main/chat/screenSigns.ts
  - src/main/chat/createChat.ts
  - src/main/remote/remoteSession.ts
  - mobile/src/chat/activityStore.ts
  - mobile/src/chat/chatTail.ts
  - mobile/src/ui/ActivityDots.tsx
---

# Phone chat: is claude doing something

The three dots under the conversation move only with proof (ADR 0007). While the phone views a
`Working` terminal, main reads its screen once a second and compares two signs with the last read: the
rows above claude's input box and the token count. claude redraws its spinner, timers and tool mark while
the API is stalled, so none of those counts. Main pushes how long it has seen nothing new, or null when it
cannot tell (no input box on screen, or just started). The frame has a terminal id and a number, never a
screen row.

The phone moves the dots under 10 seconds. From 10 seconds they stand still and a line says
`Nothing new for 10s`. With null, no frame for 5 seconds or no connection they stand still with no line.

```mermaid
flowchart LR
  view[phone view frame] --> session[remote session]
  session --> watch[activity watch]
  watch --> signs[screen signs]
  signs --> fold[compare]
  fold --> watch
  watch --> push[chat.activity push]
  push --> held[activityStore]
  held --> state[chatTail]
  state --> dots[ActivityDots]
```

| node    | what it does                                                                       | ref                                                  |
| ------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------- |
| view    | which terminal the phone looks at, or none                                         | `src/shared/remote/protocol.ts:PhoneFrameSchema`     |
| session | one watch per socket: starts on a new terminal, stops on detach and close          | `src/main/remote/remoteSession.ts:stopViewing`       |
| watch   | one tick a second while `Working`; a late read or a resize's redraw is not counted | `src/main/chat/activityWatch.ts:createActivityWatch` |
| signs   | the rows above the box and the token count; null with no box                       | `src/main/chat/screenSigns.ts:screenSigns`           |
| fold    | whether the signs show something new                                               | `src/main/chat/screenSigns.ts:foldSigns`             |
| push    | `{ terminalId, quietMs }`                                                          | `src/shared/remote/protocol.ts:chat.activity`        |
| held    | the last frame and whether it is still fresh                                       | `mobile/src/chat/activityStore.ts:useActivity`       |
| state   | `moving`, `quiet` with its words, or `unknown`                                     | `mobile/src/chat/chatTail.ts:chatTail`               |
| dots    | the motion; none with reduced motion                                               | `mobile/src/ui/ActivityDots.tsx:ActivityDots`        |
