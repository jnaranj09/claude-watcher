# Sign-off: epic 3 2026-12-21-reopen-archived-cards-from-the-api-and-m, repo /home/jnaranjo/personal/github/claude-watcher/claude-watcher, round 1, head 8f88d36ee22d

- [X] accept [ ] send back | r1-api-only | API only, no MCP reopen tool: the goals MCP is given to every session, so a reopen tool there would let any session or a prompt injection spawn claude on any archived conversation. A small follow-up can add it. | note:
- [X] accept [ ] send back | r2-spec | Spec approved after one design review pass: architect and QA, 9 of 11 findings confirmed and fixed in the spec, 2 rejected by the verifier. | note:
- [X] accept [ ] send back | r3-invariants | Invariants I1-I5 approved by the PM: a refusal opens nothing, one answer for phone and HTTP, success names the record id, list item is the record field for field, list equals the store list. | note:
- [X] accept [ ] send back | r4-order | The HTTP reopen checks the 503 gates (claude version, hooks) before 404/409, the phone's order, because both doors share one function. A stale id can get a retryable 503 before its 404. | note:
- [X] accept [ ] send back | r5-inline | The plan was built by the PM inline, not by per-task subagents: about 6 source files in one module. The final review used fresh reviewers. | note:
- [X] accept [ ] send back | r6-lock | The invariant test is committed but NOT in docs/agent/invariants.lock: the repo hook lets only you edit the manifest. After the merge, add its sha256 line for src/main/api/pastSessions.invariant.test.ts. | note:
- [X] accept [ ] send back | r7-metrics | Separate commit: metrics.py upgrade (catalog 1 to 2, mutation.per_changed_line target 5). The gate's metrics check was red on main itself. Drop that commit if you prefer to upgrade yourself. | note:
- [X] accept [ ] send back | r8-gates | No new gate added: stale-comment (11) and untested-spec-behaviour (17) are past the threshold but were already open before this epic; the gate proposal stays yours. | note:
- [X] accept [ ] send back | f8-spawnfail | Rejected: a reopen answers 201 when the pty fails to spawn. True on every door today (sessions.create and the phone too), so pre-existing; awaitSessionId would not catch it. | note:
- [X] accept [ ] send back | f9-order | Rejected: 503 before 404/409 breaks an HTTP rule. That order is a create-only comment, not an API rule (see R4). | note:
- [X] accept [ ] send back | f18-500 | Rejected: past.open does not list 500 in its OpenAPI statuses. No HTTP route lists 500 today; a cross-route fix if you want it. | note:
- [X] accept [ ] send back | q-flaky | The threat-model guard timed out once at 5052 ms against its 5 s limit during the mutation run (the known slow-guard task). Should the scanning guards get a longer timeout before pushes start failing? | note:
- [X] accept [ ] send back | q-retry | A script that retries a reopen after a timeout gets 409 already_open, not the ids of the live card. Should a reopen of a live card instead answer 200 with its ids, so retries are safe? | note:
- [X] accept [ ] send back | q-conflict | CLAUDE.md line 137 is also changed on your f17-phone-chat-view branch (protocol 7, chat.page). Expect a merge conflict on that one paragraph; keep both edits. | note:

- [X] do merge | merge pm/2026-12-21-reopen-archived-cards-from-the-api-and-m into main
