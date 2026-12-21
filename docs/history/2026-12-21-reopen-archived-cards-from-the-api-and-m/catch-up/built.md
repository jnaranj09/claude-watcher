# Reopen archived cards from the local API

A script can now list the archived cards (Past sessions) and reopen one by its record id through the local API, the same way the phone's Past sessions and the desktop's Open already did.

## What a script can call

- `GET /v1/past-sessions` with optional `?workspaceId=`: the archived cards, newest end first, state only (`id`, `sessionName`, `projectPath`, `workspaceId`, `tagIds`, `launchedAt`, `endedAt`). Unknown workspace is 404; a known one with none is `[]`.
- `POST /v1/past-sessions/{id}/open`, empty body: resumes the card in its own workspace with its folder, name and tags. It answers 201 `{ sessionId, terminalId, workspaceId }` like a create, so the script can follow the card with `/v1/sessions/{id}/events`. It runs no prompt and never takes the desktop's view.
- Errors: 404 `session_not_found`, 409 `already_open`, `folder_missing`, `transcript_missing`, `session_running_elsewhere`, 503 `claude_version`, `hooks_unavailable`.

## How it is built

The phone's list and open code moved into one shared module, `src/main/api/pastSessions.ts`. The phone and the HTTP commands both call it; each keeps only its own output fields.

```mermaid
flowchart LR
  http[HTTP past.list and past.open] --> shared[api/pastSessions.ts]
  phone[phone past.list and past.open] --> shared
  shared --> gates[version and hook gates]
  gates --> open[desktop Open decision]
  open --> hub[hub.launchAndSpawn, hidden]
```

- No MCP tool (ruling R1).
- Three error codes moved from the phone-only list to the HTTP list. The phone protocol did not change (still 7).
- Docs: README Local API (with curl), `.claude/rules/api.md`, `CLAUDE.md`, threat row T-A7, flow doc `docs/flows/api-past-sessions.md`.

## Checks

- `npm run gate:ci` green; with the mutation step green, score 83.5 (348 of 417 killed).
- New tests: invariants I1-I5 (fast-check), HTTP command tests, a real-hub test (second open is `already_open`, one spawn, view not taken), schema strictness, OpenAPI pins, and an acceptance scenario that passed against the built app.
- Reviews: design review (architect, QA; 9 fixed, 2 rejected), final review (architect, QA, security, code-reviewer; 9 fixed, 1 rejected; security had no findings), then a focused re-review of the fix commit.
- The 3 existing list tests changed with your `resume 3 tests`.

## After the merge

- Add the lock line for `src/main/api/pastSessions.invariant.test.ts` to `docs/agent/invariants.lock` (R6).
- Push main and open the PR, reinstall the desktop app, and point `whats_next.py --open` at `POST /v1/past-sessions/{id}/open`.
