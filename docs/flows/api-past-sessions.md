---
flow: api-past-sessions
checked: 2026-12-21 — new: the local API lists Past sessions and reopens one by record id, through the same selection and Open answer as the phone
covers:
  - src/main/api/pastSessions.ts
  - src/main/api/commands/pastSessionsList.ts
  - src/main/api/commands/pastSessionsOpen.ts
  - src/main/remote/commands/pastList.ts
  - src/main/remote/commands/pastOpen.ts
---

# Past sessions from a caller: list, then reopen by id

A script (HTTP, bearer token) or the phone (rpc) asks for the Past sessions; main selects them from
its own store, newest end first, and each door projects its own fields. A reopen sends the record id
only: main runs the version and hook gates, then the desktop's Open decision, which resumes the
record through the hub's one launch, hidden, in the record's workspace. Both doors share one answer.

```mermaid
flowchart LR
  hlist[GET /v1/past-sessions] --> select[selectPastSessions]
  plist[phone past.list] --> select
  select --> store[Past store list]
  hopen[POST /v1/past-sessions/id/open] --> answer[openPastSessionForCaller]
  popen[phone past.open] --> answer
  answer --> gates[version and hook gates]
  gates --> decide[openPastSession]
  decide --> launch[hub.launchAndSpawn]
  launch --> hidden[launchRequested, hidden]
```

| node   | what it does                                                         | ref                                                                 |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| hlist  | strict query, picks 7 state fields in the HTTP wire's words          | `src/main/api/commands/pastSessionsList.ts:pastSessionsListCommand` |
| plist  | the phone's list, its own 6-field projection                         | `src/main/remote/commands/pastList.ts:pastListCommand`              |
| select | unknown workspace 404; store list, filtered, sorted by end time      | `src/main/api/pastSessions.ts:selectPastSessions`                   |
| store  | hides live records and records of a missing workspace                | `src/main/persistence/pastSessions.ts:list`                         |
| hopen  | path id only; answers the ids like a create                          | `src/main/api/commands/pastSessionsOpen.ts:pastSessionsOpenCommand` |
| popen  | body id only; answers the terminal id                                | `src/main/remote/commands/pastOpen.ts:pastOpenCommand`              |
| answer | gates first, then the Open, then the refusal code map                | `src/main/api/pastSessions.ts:openPastSessionForCaller`             |
| gates  | 503 claude_version, then 503 hooks_unavailable; nothing opens        | `src/main/api/pastSessions.ts:openPastSessionForCaller`             |
| decide | record, folder, live, running elsewhere, transcript; then the launch | `src/main/pty/pastSessionOpen.ts:openPastSession`                   |
| launch | registers, spawns and synthesizes the card before it returns         | `src/main/hub/sessionHub.ts:launchAndSpawn`                         |
| hidden | the window registers the terminal without taking the view            | `src/main/hub/sessionHub.ts:launchAndSpawn`                         |
