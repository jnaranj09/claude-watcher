---
flow: goal-session-tools
checked: 2026-12-07 — new: every non-planner session gets the goals MCP server; each call's right comes from the task and goal links plus the card's live workspace
covers:
  - src/main/goals/mcp/goalAuthority.ts
  - src/main/goals/mcp/workerTools.ts
  - src/main/goals/mcp/mcpTools.ts
  - src/main/goals/mcp/goalTokens.ts
  - src/main/goals/mcp/mcpConfigFile.ts
  - src/main/goals/goalLaunch.ts
  - src/main/goals/goalPrompt.ts
---

# Goals tools: from spawn to a stored change

Every non-planner spawn gets a goals token and a `--mcp-config` file; claude lists the seven worker
tools and calls them. Each call reads the task's and goal's current links and the card's current
workspace, and only then writes through the goals store. Only `mark_task_done` is ever pre-allowed.
A planner gets its own three tools (`mcpTools.ts`) on the same endpoint and never reads the card's
workspace.

```mermaid
flowchart LR
  spawn[spawn: goalSpawnExtras] --> prompt[block and tools line]
  spawn --> token[mint goals token]
  token --> config[write --mcp-config file]
  config --> route[endpoint: token, grant]
  route --> list[tools/list by grant]
  list --> call[tools/call]
  call --> card[card's live workspace]
  card --> authority[links decide the right]
  authority --> write[store write]
  write --> emit[store emit]
  emit --> file[GOALS.md]
  emit --> view[renderer goals view]
```

| node      | what it does                                                                            | ref                                                   |
| --------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| spawn     | per spawn case: links the launch's tasks, mints the grant, decides the pre-allowed tool | `src/main/goals/goalLaunch.ts:goalSpawnExtras`        |
| prompt    | the worker block and the tools line (printed only with open linked tasks)               | `src/main/goals/goalPrompt.ts:buildWorkerPrompt`      |
| token     | memory-only bearer token and grant, one per session, fresh on every spawn               | `src/main/goals/mcp/goalTokens.ts:createGoalTokens`   |
| config    | the 0600 config file argv names (SEC-6 port check first)                                | `src/main/goals/mcp/mcpConfigFile.ts:grantMcpConfig`  |
| route     | 401 without the token, then the grant picks the tool set                                | `src/main/mcp/mcpEndpoint.ts:handleMcpRequest`        |
| list      | the seven worker tools, or the planner's three                                          | `src/main/goals/mcp/mcpTools.ts:createMcpTools`       |
| call      | strict Zod args per tool, refusal codes only                                            | `src/main/goals/mcp/workerTools.ts:createWorkerTools` |
| card      | the workspace the card is in at this call, never cached                                 | `src/main/goals/mcp/workerTools.ts:sessionWorkspace`  |
| authority | the session's current links in that workspace decide the right                          | `src/main/goals/mcp/goalAuthority.ts:canTouchTask`    |
| write     | a status or a rename, kept on a refused disk write and reported                         | `src/main/persistence/goals.ts:setTaskStatus`         |
| emit      | the store tells its listeners                                                           | `src/main/persistence/goals.ts:createGoalsStore`      |
| file      | the goal's folder file, rewritten on every change                                       | `src/main/goals/goalsFile.ts:createGoalsFileExporter` |
| view      | the validated goals view pushed to every window                                         | `src/main/index.ts:pushGoalsView`                     |
