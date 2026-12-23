---
flow: phone-chat
checked: 2026-12-23 — the newest page also answers `queued`, a message claude took in the middle of a turn shows as a prompt, and the status row is gone (`ChatView` draws a tail after the last item, `phone-chat-send.md`, and goes to the end again one frame after its height changes); the read path is unchanged
covers:
  - src/main/chat/createChat.ts
  - src/main/chat/chatSource.ts
  - src/main/chat/chatPage.ts
  - src/main/chat/chatReader.ts
  - src/main/chat/lru.ts
  - src/main/chat/chatAdapter/index.ts
  - src/main/chat/chatAdapter/walk.ts
  - src/main/chat/chatAdapter/items.ts
  - src/main/chat/chatAdapter/queue.ts
  - src/main/chat/chatAdapter/blocks.ts
  - src/main/chat/chatAdapter/lexCache.ts
  - src/main/chat/chatAdapter/marked.ts
  - src/main/remote/commands/chatPage.ts
  - src/main/remote/commands/chatItem.ts
  - src/shared/remote/chat.ts
  - mobile/src/chat/chatBinding.ts
  - mobile/src/chat/chatStore.ts
  - mobile/src/chat/chatData.ts
  - mobile/src/chat/merge.ts
  - mobile/src/chat/ChatView.tsx
  - mobile/src/chat/ChatItemView.tsx
  - mobile/src/chat/ChatBlocks.tsx
  - mobile/src/chat/CopyButton.tsx
  - mobile/src/chat/LinkSheet.tsx
  - mobile/src/chat/PastChatScreen.tsx
  - mobile/src/ui/SegmentedButton.tsx
---

# Phone chat: read a conversation from the transcript

The phone's Chat view shows a session's conversation as typed blocks, never HTML. A terminal opens
in it; sending and Stop are in `phone-chat-send.md`. Main reads the
transcript by session id only (never a path from a hook body, a Past record or the phone), backward,
one page at a time. A live terminal's `chat.changed { terminalId }` push (the transcript grew,
coalesced per terminal, sent by `remoteSession.ts`) tells the phone to pull the newest page again;
a Past record is read once. The newest page also answers `queued`: the texts the operator sent that
claude still holds, replayed from the transcript's queue lines (ADR 0007). The `Chat` / `Terminal` switch on the terminal screen is the `SegmentedButton`.
After a `/clear` the card keeps the old session id until the new id's first hook (the next
prompt), so until then Chat reads the old conversation (known limit, owner 2026-12-17).

```mermaid
flowchart LR
  push[chat.changed] --> bind[chatBinding]
  bind --> store[chatStore]
  store --> data[chatData]
  data --> cmd[chat.page rpc]
  cmd --> service[chat service]
  service --> source[chatSource]
  source --> reader[backward reader]
  reader --> adapter[adapter]
  adapter --> queue[queue replay]
  adapter --> answer[ChatPage answer]
  answer --> data
  store --> view[ChatView]
  view --> item[ChatItemView]
  item --> copy[CopyButton]
  copy --> data
  past[PastChatScreen] --> view
```

| node    | what it does                                                                                                                                     | ref                                                    |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| push    | the pull signal for every live terminal whose transcript grew, coalesced per terminal; the phone pulls only for a terminal it has a view open on | `src/main/remote/remoteSession.ts:send`                |
| bind    | turns a frame or a reconnect into a pull of the open view's newest page; never re-asks one session id                                            | `mobile/src/chat/chatBinding.ts:bindChat`              |
| store   | held items per target, one pull at a time, merge of newest and earlier pages                                                                     | `mobile/src/chat/chatStore.ts:useChatStore`            |
| data    | one `chat.page` / `chat.item` call, the answer checked again with the shared schema                                                              | `mobile/src/chat/chatData.ts:loadChatPage`             |
| cmd     | the rpc command: body parsed by `runRpc`, then the service                                                                                       | `src/main/remote/commands/chatPage.ts:chatPageCommand` |
| service | page and item reads, cursors, caps, the read cache                                                                                               | `src/main/chat/chatPage.ts:createChatService`          |
| source  | finds `<sessionId>.jsonl` by session id and re-checks the real path                                                                              | `src/main/chat/chatSource.ts:createChatSource`         |
| reader  | complete lines, newest first, within the read budget                                                                                             | `src/main/chat/chatReader.ts:readBackward`             |
| adapter | walks the conversation branch, lexes markdown, builds items and blocks within the caps                                                           | `src/main/chat/chatAdapter/index.ts:buildPage`         |
| queue   | which sent texts claude still holds (equal texts count one by one); only a text the phone could have typed leaves main                           | `src/main/chat/chatAdapter/queue.ts:replayQueue`       |
| answer  | the page shape, checked in main before it is sent                                                                                                | `src/shared/remote/chat.ts:ChatPageSchema`             |
| view    | the list and its tail, Show more, the New messages chip, the failure and empty states                                                            | `mobile/src/chat/ChatView.tsx:ChatView`                |
| item    | one message and its blocks as native views                                                                                                       | `mobile/src/chat/ChatItemView.tsx:ChatItemView`        |
| copy    | copies one message or code block byte for byte, fetching a cut message through `chat.item`                                                       | `mobile/src/chat/CopyButton.tsx:CopyButton`            |
| past    | reads a Past record in the Chat view; Open sits in its top bar                                                                                   | `mobile/src/chat/PastChatScreen.tsx:PastChatScreen`    |
