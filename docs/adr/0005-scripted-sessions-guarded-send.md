# 0005 — Scripted sessions: a caller may type a message into a card the operator marked

Status: accepted (2026-12-21), with the F18 spec; decisions 2, 3, 5 and 6 amended for the phone by ADR 0006

## Context

The owner wants PM sessions that run without him typing: an orchestrator session launches PM
cards through the API and gives each one work (`/pm claim <n>`) (owner, 2026-12-21).

The app's rules forbid exactly that today:

- `.claude/rules/api.md`: the API is "a CONTROL surface, not a content one"; "Don't accept caller
  prose (no free-text `prompt` field — that is RCE behind one token)".
- technical-taste.md §2 "Type, never submit"; §7 "No caller prose"; §11 "Auto-submit into
  claude? Never, except a template's initial prompt"; §13 rejects "Auto-submit (`\r`)" and
  "Free-text prompts from API callers".
- `.claude/agents/code-reviewer.md` checks "no caller prose".

The owner asked for this himself, so it is a reversal by the owner, not an agent reviving a
rejected idea.

## Decision

1. A template has two switches, off by default: `Scripted` and `Can send to sessions`. A card
   launched from it keeps them for its life (`/clear`, Reopen, Resume). Absent means off.
2. Caller prose may reach claude only through one route, `sessions.send`
   (`POST /v1/sessions/{id}/messages`) and its MCP twin `send_to_session` (`/mcp/sessions`, given
   only to `Can send to sessions` cards, which cannot send to themselves), and only into a
   `Scripted` card.
3. Main presses Enter for the caller only through the guarded-send core (`src/main/send/`): the
   hooks say the card is free (`WaitingForInput`, `YourTurn` or `Working`, no question open), the
   operator has not typed for 500 ms (a lone terminal focus report is not typing), the mirror shows
   claude's input box empty (one row, the cursor right after the prompt), main pastes, and main
   presses Enter only when the box shows exactly the sent text and no operator write since the
   paste. Otherwise it refuses with a code.
   The core never answers a permission prompt, a question or a `Needs you` ask. (ADR 0006: the
   phone's Send may answer a `Needs you` ask, never a permission prompt or a question menu.)
   - A box still empty at the deadline answers `send_left_in_box` (not to be retried): the paste
     may still be queued in the pty and land later.
   - An installed claude whose major.minor is untested, or whose version cannot be read, is
     `claude_untested`.
   - A throw inside a send settles it with no further write.
4. The text is one line of at most 500 characters: no control characters, no U+2028 or U+2029, no
   leading `!` (shell mode) and no bare slash command (spaces around it do not make it an argument).
5. Every other rule stands: the template create still runs only the operator's prompt; a card
   that is not `Scripted` takes no caller text; the wire stays state-only for every other route.
6. A card's `scripted` flag is state, so the board, the local API and the paired phone carry it
   (remote protocol 8). The phone has no send of its own
   (changed by ADR 0006: it has one, and the protocol is now 9).

## Consequences

- A holder of the API token, or a `Can send to sessions` card, can run any prompt or slash
  command (with an argument) in a `Scripted` card. That is the point of the switch; the operator
  turns it on per template.
- A prompt-injected sending session can drive scripted cards. Accepted by the owner (MCP reach,
  option A, 2026-12-21), bounded to sends from a `Can send to sessions` card into `Scripted`
  cards.
- The send depends on how claude draws its input box. The core refuses an untested claude
  major.minor (`claude_untested`); a new claude needs new reader fixtures.
- The phone app is rebuilt for protocol 8.
- The living docs above are amended in the same change: each keeps its rule and names this ADR's
  exception. The threat rows are T-A8 and T-A9 (`docs/threat-model.md`).
