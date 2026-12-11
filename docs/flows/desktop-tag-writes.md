---
flow: desktop-tag-writes
checked: 2026-12-11 — a refused Past tag write lists again while the Past page is open (it dropped an in-flight read); the flow is unchanged
covers:
  - src/renderer/src/stores/tagsStore.ts
  - src/renderer/src/stores/pastSessionsStore.ts
  - src/renderer/src/lib/tagRefusalCopy.ts
  - src/main/ipc/tagToggleIpc.ts
  - src/main/ipc/sendPastSessionsChanged.ts
  - src/main/ipc/wirePastSessionsChanged.ts
  - src/main/tags/tagToggle.ts
---

# Desktop tags: one tag per call, and the Past page follows changes

A click in a tag picker (a card's, a rail peek's, a Past record's form) records its changed tags
as pending at once, then sends one `{ id, tagId, on }` call per changed tag, in order, through the
session's write chain. Main runs the one tag write (`tagToggle.ts`) and answers the tags (live) or
the whole list (Past); a refusal is its code. Any change to the listed Past records pushes
`past-sessions:changed`, and an open Past page lists again, newest answer wins.

```mermaid
flowchart LR
  pick[picker click] --> chain[setSessionTags: one call per tag]
  chain --> past[setPastSessionTag]
  chain --> live[session:tag]
  past --> ptag[past-sessions:tag]
  live --> toggle[tagToggle.ts]
  ptag --> toggle
  chain --> refusal[refusal copy]
  toggle --> store[Past store onChange]
  store --> wire[wirePastSessionsChanged]
  wire --> send[sendPastSessionsChanged]
  send --> reload[open Past page lists again]
```

| node    | what it does                                                           | ref                                                                         |
| ------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| pick    | the picker's list after the click, from what it showed                 | `src/renderer/src/stores/tagsStore.ts:applyPendingTags`                     |
| chain   | pending at once; one awaited call per changed tag; stops at a refusal  | `src/renderer/src/stores/tagsStore.ts:setSessionTags`                       |
| past    | the Past form's writer: hydrates from the answered list, then resolves | `src/renderer/src/stores/pastSessionsStore.ts:setPastSessionTag`            |
| live    | parses `TagToggleSchema`, toggles a live card, answers its tags        | `src/main/ipc/tagToggleIpc.ts:handleSessionTag`                             |
| ptag    | parses `TagToggleSchema`, toggles a record, answers the list           | `src/main/ipc/tagToggleIpc.ts:handlePastSessionTag`                         |
| toggle  | the one read, toggle, check, write in main                             | `src/main/tags/tagToggle.ts:togglePastTag`                                  |
| refusal | the code inside Electron's wrapped message, longest key first          | `src/renderer/src/lib/tagRefusalCopy.ts:tagRefusalCode`                     |
| store   | fires after a change to the listed records                             | `src/main/persistence/pastSessions.ts:onChange`                             |
| wire    | subscribes the desktop sender to the Past store                        | `src/main/ipc/wirePastSessionsChanged.ts:wirePastSessionsChanged`           |
| send    | the empty push, parsed once, to a live window                          | `src/main/ipc/sendPastSessionsChanged.ts:sendPastSessionsChanged`           |
| reload  | while the Past page is open, lists again; an older answer is dropped   | `src/renderer/src/stores/pastSessionsStore.ts:subscribePastSessionsChanged` |
