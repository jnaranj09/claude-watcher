# 0007 — Phone chat: activity is read from the screen, the queue from the transcript

Status: accepted (2026-12-23, by PM ruling), with the F23 spec. Amends ADR 0003, decision 1, for one signal, and says how
ADR 0006, decision 4, is kept.

## Context

The phone's Chat shows nothing while claude writes a long reply: claude writes the reply to the transcript
in one piece, at the end. The owner wants a sign of life that never fools him, and wants to see whether a
message he sent is queued.

Measured on claude 2.1.357 (2026-12-23):

- Raw pty output is no proof. claude redraws its spinner at least every 0.96 s while the API is fully
  stalled.
- What the screen says is proof: reply text, tool output and the token count change every 1 to 2 s
  while a reply streams, and not at all in a stall.
- Deep thinking changes nothing on the screen for 48 s and more. It looks the same as a stall.
- The transcript has a line for every queue change (`enqueue`, `dequeue`, `remove`, `popAll`), but many `enqueue` lines
  have no text and `dequeue` never has one.

## Decision

1. Main compares the signs of claude's screen once a second, only for the terminal the phone views and only
   while its card is `Working`. Spinner, timers, the blinking tool mark and claude's own waiting notice are
   not signs. Without claude's input box on screen the answer is "cannot tell".
2. Main tells the phone only `chat.activity { terminalId, quietMs }`: how long nothing new showed, or null for
   "cannot tell". Never any screen content. The conversation itself still comes only from the
   transcript (ADR 0003).
3. The phone moves its dots only while `quietMs` is under 10 s. After that it says "Nothing new for …",
   never that claude is stuck or idle.
4. The newest `chat.page` carries `queued`: the operator's texts still in claude's queue, replayed from the
   transcript's queue lines; a text whose own message line shows is never in it. The phone says `Queued` only for a text in that list.
5. A tap on Send moves the text from the box to a pending bubble. The bubble keeps it until main says it was
   sent, the owner takes it back, or the terminal is gone. A message main said was sent is never taken back. Nothing is sent again by itself.
6. The remote protocol goes to 10.

## Consequences

- A long silent command or deep thinking shows "Nothing new", and that is true.
- The signal depends on how claude draws its screen. A change there makes the dots stop, not move:
  no input box found is "cannot tell". Real captures pin the reader
  (`src/main/chat/activity.invariant.test.ts`).
- One screen read a second while the phone views a working terminal.
- The phone app is rebuilt for protocol 10.
