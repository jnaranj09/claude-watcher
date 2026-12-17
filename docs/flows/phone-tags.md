---
flow: phone-tags
checked: 2026-12-17 — PastChatScreen (a Past row's Read button; Open sits in its top bar; reads the record in the Chat view, no tag or push path touched; covers gains it); earlier, the `past.changed` window moved out of remoteSession into `coalescer.ts` (keyed, same timing; node coalesce); earlier, tagToggleContext added (the tag write binding, moved out of index.ts; node bind); TagChip reads its × TalkBack name from removeTagFilterLabel; tagWriteAnswer takes TagWriteRefusal from schemas/tag.ts; covers gain the phone tag stores, checklist, sheet, CheckRow, TagChip, tag colours and changeEmitter
covers:
  - src/main/remote/coalescer.ts
  - src/main/remote/commands/sessionsTag.ts
  - src/main/remote/commands/pastTag.ts
  - src/main/remote/commands/tagWriteAnswer.ts
  - src/main/tags/tagToggleContext.ts
  - src/main/persistence/changeEmitter.ts
  - mobile/src/screens/tagsStore.ts
  - mobile/src/screens/pastStore.ts
  - mobile/src/screens/TagChecklist.tsx
  - mobile/src/screens/PastTagsSheet.tsx
  - mobile/src/chat/PastChatScreen.tsx
  - mobile/src/ui/CheckRow.tsx
  - mobile/src/ui/TagChip.tsx
  - mobile/src/ui/tagColors.ts
---

# Phone tags: one tag per rpc, and the pushes that keep the phone current

The phone turns one tag on or off per call: `sessions.tag` on a live card, `past.tag` on an ended
record, each with the body `{ id, tagId, on }` (`TagToggleSchema`, parsed once by `runRpc`). Both
run the one tag write in main through `ApiContext.tagToggle` (bound by `tags/tagToggleContext.ts`
to `tags/tagToggle.ts`, the same core the desktop's IPC runs); no command reaches the tags store. Each socket also gets the whole tag list
as `tags` after `files.offers` and on every tags-store change, and `past.changed` (coalesced, 250 ms)
when the Past store's listed records change.

```mermaid
flowchart LR
  rpc[runRpc: TagToggleSchema] --> live[sessions.tag]
  rpc --> past[past.tag]
  live --> ctx[ApiContext.tagToggle]
  past --> ctx
  ctx --> bind[tagToggleContext.ts]
  bind --> toggle[tagToggle.ts]
  live --> answer[status and tagIds]
  past --> answer
  tags[tags store onChange] --> frame[tags frame]
  pastStore[Past store onChange] --> coalesce[past.changed window]
```

| node      | what it does                                                         | ref                                                          |
| --------- | -------------------------------------------------------------------- | ------------------------------------------------------------ |
| rpc       | finds the command, parses the body once, runs it                     | `src/main/remote/remoteSession.ts:runRpc`                    |
| live      | one tag on a live card                                               | `src/main/remote/commands/sessionsTag.ts:sessionsTagCommand` |
| past      | one tag on an ended record                                           | `src/main/remote/commands/pastTag.ts:pastTagCommand`         |
| ctx       | the commands' one tag writer                                         | `src/main/api/registry.ts:tagToggle`                         |
| bind      | live to the hub, past to the Past store; no hub: `session_not_found` | `src/main/tags/tagToggleContext.ts:buildTagToggle`           |
| toggle    | the one read, toggle, check, write in main                           | `src/main/tags/tagToggle.ts:toggleLiveTag`                   |
| answer    | maps a refusal to its status (404, 409, 500) or answers the tags     | `src/main/remote/commands/tagWriteAnswer.ts:tagWriteAnswer`  |
| tags      | the whole list, global first, capped at `TAGS_FRAME_MAX`, on change  | `src/main/remote/remoteSession.ts:sendTags`                  |
| frame     | the order of the list: each workspace's draw order, joined           | `src/main/remote/remoteSession.ts:tagsFrameOrder`            |
| pastStore | subscribes the socket to the Past store's change signal              | `src/main/remote/remoteSession.ts:subscribe`                 |
| coalesce  | quiet: send now and open the window; a marked window sends once more | `src/main/remote/coalescer.ts:createKeyedCoalescer`          |
