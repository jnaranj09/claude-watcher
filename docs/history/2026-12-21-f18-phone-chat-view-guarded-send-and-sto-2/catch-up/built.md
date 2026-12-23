The phone's Chat view can now send a message to claude and stop it. It was tried on an emulator with a real claude 2.1.357. It was not tried on your own phone.

## What you get on the phone

- Chat opens first when you open a session. The Chat / Terminal switch stays.
- A `Message` box with `Send`, on any card.
- `Stop` while claude is working.
- Your text stays in the box when a send is refused.

![First message to a new session, and the answer](first-message.png)

![A message queued while claude works, and Stop](queue-and-stop.png)

![A reply when claude asks something](answer-a-question.png)

## How a send works

```mermaid
flowchart TD
  tap[You tap Send] --> read[Main reads claude's screen]
  read --> empty{Input box visible and empty?}
  empty -- yes --> paste[Main pastes the text]
  paste --> same{Box shows exactly your text?}
  same -- yes --> enter[Main presses Enter]
  same -- no --> left[No Enter, Chat says to check Terminal]
  empty -- no --> refuse[Nothing is typed, your text stays in the box]
```

- With a draft in Terminal, Chat says `Finish or clear the draft in Terminal.` The draft and your text are both kept.
- With a permission prompt, a question menu or a form open, nothing is typed.

![A draft in Terminal: the send is refused and nothing is lost](draft-in-terminal.png)

## Long messages and large text

![A long message](long-message.png)

![200% text size, and no connection](large-text-and-offline.png)

![200% text size with a text that is too long](large-text-too-long.png)

## Also fixed

- The send from PR 29, already on main, refused every real card. This merge fixes it.

## Known limits

- A `Stop` before claude's first words puts your prompt back in claude's box. Clear it in Terminal before the next send.
- `Stop` is refused when claude's box is not on the screen, for example in a subagent's view.
- In claude's agent view with a text typed in it, `Stop` can press Esc in that view.
- When claude draws its slash list above the box, `Stop` may not see the list.
- A claude that hides the terminal's cursor refuses every send. The setting `CLAUDE_CODE_NATIVE_CURSOR=1` shows it.
- `Stop` can say that it worked on a terminal that is just closing.

## Checks

- Three review passes. The last one found two missing tests and no bug.
- The guards were broken on purpose to see a test fail. A few low-risk lines still have no test, for example the field's height in its first moment on screen.
- The full gate ran on the last commit. Its result is on this page.

## Follow-ups

- Add the lock lines for the five new safety tests, after the merge.
- Redraw one component in `design/phone-ui.pen`.
- The fake claude in the older locked tests does not draw the session name in the border.
- The title of one locked reminders test still names the old protocol version.
- A card that needs you shows two `Terminal` buttons in Chat. Is one enough?
- A new PM clone should copy the repo's git address.
