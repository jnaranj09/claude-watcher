---
flow: scripted-send
checked: 2026-12-21 — send.ts: rule order and the trimmed bare-command check, same flow. Partial: only the request shape and the text rule are built; the doors, the guarded send and the card flags follow
covers:
  - src/shared/schemas/send.ts
---

# Scripted send: one line into a scripted card

A send carries one line of text. The shape refuses anything that is not one plain line before any
card is looked at, and a refusal names the rule's code, never the text (ADR 0005).

```mermaid
flowchart LR
  body[send request body] --> rule[text rule]
```

| node | what it does                                 | ref                                                 |
| ---- | -------------------------------------------- | --------------------------------------------------- |
| body | strict `{ text }`, nothing else rides it     | `src/shared/schemas/send.ts:SessionsSendBodySchema` |
| rule | 1 to 500 characters, one line, no shell mode | `src/shared/schemas/send.ts:SendTextSchema`         |
