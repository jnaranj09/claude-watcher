# 0006 — The paired phone may send into any card, and stop a turn

Status: accepted (2026-12-22), with the F22 spec. Amends ADR 0005, decisions 2, 3, 5 and 6, for the
phone only.

## Context

ADR 0005 lets a caller's text reach claude only in a card the operator marked `Scripted`, and says
"The phone has no send of its own". Its callers are programs: a holder of the API token, or a claude
session with the send tool.

The phone's Chat view (ADR 0003) needs a reply box. Its sender is the operator, on the one paired
device. That device can already type any key into any terminal with `input` frames, with no check of
what claude's input box holds.

The owner decided on 2026-12-22 that the phone's Send works on any card.

## Decision

1. The guarded-send core has two doors. `scripted` (the default) is ADR 0005 as it stands: the API and
   the MCP tool. `operator` skips the `Scripted` check and takes two more statuses. Every other check is
   the same, an open question menu of claude's (`questionOpen`) and `NeedsPermission` included.
   - `Connecting`: a new session until its first prompt, when claude has sent no hook.
   - `NeedsAttention`: claude ended its turn with a question or a `Needs you:` line. Answering it is the
     main use of the phone's Send.
   - Limits: before a first hook, and under `NeedsAttention` when an MCP server's input form or link is
     open (it sets that status and no question flag), only the screen read stands between the text and
     that screen. The same holds for claude's own question menu or permission prompt when main has
     lost track of it: a `PreToolUse(AskUserQuestion)` with no `tool_use_id` is not tracked, and main's
     own `Stop` clears a subagent's open prompt. On claude 2.1.357 those screens and the trust
     question draw no input box, or, with a draft typed before the form arrived, a dialog over the box.
2. Only the phone's command `chat.send` reaches the operator door, and only its command `chat.stop`
   reaches Stop. No request can name a door.
3. `chat.stop` writes one Esc, only while the card is `Working` with no question open, claude's own input
   box is on screen with no list or dialog, and nobody typed in that terminal in the last 2 seconds. A
   screen with no readable box (an MCP form, a row of the question menu, a subagent's view) and the agent
   view's placeholder box are refused. A second Esc on an idle claude
   clears the operator's draft (its "esc again" state lasts 892 ms on 2.1.356), and an Esc on an open list
   closes only the list.
4. The phone keeps the text unless main says it was sent or the terminal is gone, and never sends again
   by itself.
5. While Chat shows, the phone's keyboard does not change the terminal's size, and main refuses a text
   that cannot be drawn in full there: the core confirms only what it can see.
6. The remote protocol goes to 9.

## Consequences

- API and MCP callers gain nothing.
- A stolen, unlocked, paired phone can already type into every terminal; this adds no new reach.
- Chat's Send depends on the claude versions the core is tested with (`claude_untested`). Terminal
  always works.
