---
flow: phone-rpc
checked: 2026-12-23 — remoteSession: each socket gets its own activity watch and a new push `chat.activity` (`phone-chat-activity.md`), PROTOCOL_VERSION 9 to 10; the rpc path is unchanged; earlier (2026-12-22), `remoteCommands` gains `chat.send` and `chat.stop`, `ApiContext` gains `phoneChat`, PROTOCOL_VERSION 8 to 9 with their refusal codes; the rpc path is unchanged; earlier (2026-12-21), registry.ts: `SendToSession` is imported from `send/guardedSend.ts`, where the type now lives; the rpc flow is unchanged; earlier, registry.ts: `ApiContext.sendToSession` and the 202 and 403 answers, for the HTTP `sessions.send` only; no remote command uses them and the rpc flow is unchanged; earlier, protocol.ts: PROTOCOL_VERSION 7 to 8, the board card's schema now accepts an optional `scripted`, which nothing filled at that step (the board delta carries it now); the rpc flow is unchanged; earlier, registry.ts: only the `ApiContext.pastSessions` comment changed (it now serves the phone and the local API); the rpc path is unchanged; earlier (2026-12-17): remoteSession: `past.changed` moves onto a per-socket keyed coalescer (same 250 ms timing) and a new `chat.changed { terminalId }` push gets its own, keyed by terminal (`CHAT_CHANGED_WINDOW_MS`), fed by `hub.onTranscriptGrow`; the rpc path is unchanged; earlier, remoteSession sends desktop reminders as the existing `alert` frame (one local `sendAlert` for both alerts, protocol stays 6); the rpc path is unchanged; earlier, `ApiContext` gains `shortcuts` and the protocol goes to version 6 with three new launch codes
covers:
  - mobile/src/connection/rpc.ts
  - mobile/src/connection/client.ts
  - mobile/modules/remote-service/index.ts
  - mobile/modules/remote-service/android/src/main/java/expo/modules/remoteservice/RemoteConnection.kt
  - src/main/remote/remoteServer.ts
  - src/main/remote/remoteSession.ts
  - src/shared/remote/protocol.ts
  - src/main/remote/commands/index.ts
  - src/main/api/registry.ts
---

# Phone remote: one rpc

The paired phone runs a command over its WebSocket: an `rpc` frame goes out, one `rpc.result` frame
comes back. The phone's commands are their own list (`remoteCommands`), built with the same
`defineCommand` as the HTTP API.

```mermaid
flowchart LR
  call[phone: rpc call] --> client[phone client: rpc frame]
  client --> native[remote-service module]
  native --> socket[Android socket]
  socket --> server[remote server: Origin, token, upgrade]
  server --> parse[parse frame]
  parse --> schema[PhoneFrameSchema]
  schema --> onrpc[on rpc]
  onrpc --> run[run the command]
  run --> list[remoteCommands]
  list --> define[defineCommand]
  run --> result[rpc.result frame]
  result --> client
```

| node   | what it does                                            | ref                                                                                                                   |
| ------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| call   | pending calls by id, the phone-side timeout             | `mobile/src/connection/rpc.ts:createRpc`                                                                              |
| client | sends the `rpc` frame, settles the call on `rpc.result` | `mobile/src/connection/client.ts:createClient`                                                                        |
| native | the JS face of the native socket module                 | `mobile/modules/remote-service/index.ts:requireNativeModule`                                                          |
| socket | owns the WebSocket in the Android service               | `mobile/modules/remote-service/android/src/main/java/expo/modules/remoteservice/RemoteConnection.kt:RemoteConnection` |
| server | Origin 403, device token 401, then the upgrade          | `src/main/remote/remoteServer.ts:createRemoteServer`                                                                  |
| parse  | one text frame to a typed frame, or `bad_frame`         | `src/main/remote/remoteSession.ts:parseFrame`                                                                         |
| schema | fail-closed shape of every phone frame                  | `src/shared/remote/protocol.ts:PhoneFrameSchema`                                                                      |
| onrpc  | runs the rpc and sends its result                       | `src/main/remote/remoteSession.ts:onRpc`                                                                              |
| run    | finds the command, checks input, runs it, checks output | `src/main/remote/remoteSession.ts:runRpc`                                                                             |
| list   | the phone's command list                                | `src/main/remote/commands/index.ts:remoteCommands`                                                                    |
| define | the shared command building block                       | `src/main/api/registry.ts:defineCommand`                                                                              |
| result | the answer frame, matched to the call by id             | `src/main/remote/remoteSession.ts:rpc.result`                                                                         |
