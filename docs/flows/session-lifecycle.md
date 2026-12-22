---
flow: session-lifecycle
checked: 2026-12-21 — appLivePastSessions: the app's live records are built by a tested factory that wires `tasksMarkDone` (goals tokens) and `canSend` (`launchService.canSendFor`), same values as before; the lifecycle is unchanged; earlier, hookServer: a bearer handler's answer is written by one helper (`writeBearerAnswer`), now or once a later tool settles, same behaviour; the lifecycle is unchanged; earlier, boardStore: the board projection keeps the delta's `scripted` (only when on) so the card draws its `Scripted` band, the lifecycle is unchanged; earlier, hookServer/sessionEngine: an MCP tool may answer later (the sessions server's send), so a bearer route's response can be a promise (a rejection is a 500 like a throw), and the engine serves `/mcp/sessions` and moves its token with the card; the lifecycle is unchanged; earlier, sessionEngine/launchSession: `adoptCard` moves the launch binding before the re-keyed card's upsert (so the new id's first live record already knows `canSendFor`), and `canSendFor` prefers the bound terminal, then the newest recipe; the lifecycle is unchanged; earlier, launchSession/launchSynthesis/enrichDelta: a launch's `scripted` / `canSend` (scripted sessions) ride the launch override, every spawn gets `canSend`, the card is born with `scripted` and the enriched delta carries it (`scriptedFlagsOf` copies only the flags that are on), the lifecycle is unchanged; earlier, reducer/sessionEngine: the reducer's ST-2 `questionOpen` is now on its API and the board gains a read-only `questionOpenFor` (the guarded send's card check), the lifecycle is unchanged; earlier, sessionEngine/sessionHub: the transcript tail reports growth (`onGrow`) into a new `onTranscriptGrow` feed and a `grown` set (`transcriptGrown`, dropped on `session.removed`) for the phone Chat view, the lifecycle is unchanged; earlier, sessionEngine/sessionHub: a new `onReminded` feed passes each desktop reminder to the phone server (name, tool, wait), the lifecycle is unchanged; earlier, launchFromTemplateIpc.ts: the whole template-launch handler body moved in (launchFromTemplateRequest: plan, then the version gate, then the spawn), same order and behaviour; earlier, boardStore: selector comments only (the busy-button selector gets its own); earlier, boardStore: the name prompt also records which start button is busy (Create or Skip prompt), view-state only; earlier, Reopen: mintSpawn passes the initial prompt on the first spawn only, the first-open dead-pane rule stays (new reason: never start a new claude unseen); earlier, preload: launchFromTemplate takes a request object (template id, name, run or skip prompt choice); main plans the prompt in launchFromTemplateIpc.ts before the version gate; the lifecycle is unchanged
covers:
  - src/main/hub/sessionHub.ts
  - src/main/pty/launchSession.ts
  - src/main/pty/launchSynthesis.ts
  - src/shared/launch/scriptedFlags.ts
  - src/main/ipc/launchFromTemplateIpc.ts
  - src/main/c9watch/reducer.ts
  - src/main/hooks/hookServer.ts
  - src/main/hooks/hookChannel.ts
  - src/shared/schemas/hookEvent.ts
  - src/main/hub/sessionEngine.ts
  - src/main/hooks/hookStatus.ts
  - src/main/c9watch/enrichDelta.ts
  - src/main/c9watch/shipGate.ts
  - src/preload/index.ts
  - src/renderer/src/stores/boardStore.ts
  - src/main/persistence/appLivePastSessions.ts
---

# Session lifecycle: launch, hooks, board

A launch mints the session id and the card in main; from then on claude's hook POSTs move the card.
Every change leaves the reducer as a delta and reaches the renderer's board store over
`CH.watchEvents`. One way only: the renderer never writes session truth.

```mermaid
flowchart LR
  launch[launch request] --> mint[mint --session-id]
  mint --> synth[build the card]
  synth --> upsert[reducer: upsert launched]
  hook[hook POST /h/token/] --> channel[channel token check]
  channel --> schema[HookEventSchema]
  schema --> engine[engine: on hook event]
  engine --> status[hook to status]
  status --> apply[reducer: apply status]
  upsert --> delta[handleDelta]
  apply --> delta
  delta --> enrich[enrich]
  enrich --> gate[ship gate]
  gate --> preload[preload watch.onEvents]
  preload --> store[board store]
```

| node    | what it does                                                   | ref                                                     |
| ------- | -------------------------------------------------------------- | ------------------------------------------------------- |
| launch  | registers the launch recipe and spawns the pty                 | `src/main/hub/sessionHub.ts:launchAndSpawn`             |
| mint    | mints the session uuid and binds it to the terminal            | `src/main/pty/launchSession.ts:mintSpawn`               |
| synth   | builds the instant card (`Connecting`, workspace, launch tags) | `src/main/pty/launchSynthesis.ts:buildLaunchedSession`  |
| upsert  | puts the launched session on the board                         | `src/main/c9watch/reducer.ts:upsertLaunched`            |
| hook    | the hook listener; reads each POST body                        | `src/main/hooks/hookServer.ts:createHookServer`         |
| channel | the path token must belong to the session it speaks for        | `src/main/hooks/hookChannel.ts:channelAllows`           |
| schema  | fail-closed parse of the hook body                             | `src/shared/schemas/hookEvent.ts:HookEventSchema`       |
| engine  | name read-back, rebind, transcript tail, then the status       | `src/main/hub/sessionEngine.ts:onHookEvent`             |
| status  | maps a hook event to a status change (or none)                 | `src/main/hooks/hookStatus.ts:hookStatus`               |
| apply   | applies the change, emits deltas                               | `src/main/c9watch/reducer.ts:applyHookStatus`           |
| delta   | the one chokepoint every delta goes through                    | `src/main/hub/sessionEngine.ts:handleDelta`             |
| enrich  | validates and enriches `session.updated` at source             | `src/main/c9watch/enrichDelta.ts:enrichDelta`           |
| gate    | launched sessions only reach the board                         | `src/main/c9watch/shipGate.ts:shouldShipToBoard`        |
| preload | the typed bridge that hands deltas to the renderer             | `src/preload/index.ts:onEvents`                         |
| store   | applies the delta to the renderer's view of the board          | `src/renderer/src/stores/boardStore.ts:applyWatchEvent` |
