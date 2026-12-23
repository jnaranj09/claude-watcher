---
paths:
  - 'mobile/src/**'
  - 'mobile/App.tsx'
  - 'mobile/eslint.config.mjs'
---

# Rule: the phone app's design system (`mobile/src/ui/`)

Material 3 is the rule book, our own primitives are the parts, and our identity is tokens (spec
2026-11-25 §9). No UI kit (`react-native-paper`, `@expo/ui`): Alternative O. Only primitives style a
control; a screen composes them and lays them out with `View`.

- **Touch targets are at least 48 dp, with 8 dp between neighbours.** A small visual gets a 48 dp
  row (`Chip`) or `hitSlop` (`Switch`). Sensor: `mobile/src/ui/touchTarget.test.tsx` renders every
  primitive exported from `mobile/src/ui/index.ts` and fails on a pressable under 48 dp or a primitive with
  no sample. The 8 dp gap: Prose only. One exception: the filter sheet's day grid puts 7 `DayCell`s of
  at least 48 dp edge to edge (336 dp, the tight body of a 360 dp window), centred on a wider window and
  scrolling sideways on a narrower one. The cell's 48 dp size: `touchTarget.test.tsx` (its `DayCell`
  samples); the centring: `mobile/src/screens/DayGrid.center.test.tsx`; the gap itself is Prose only.
- **Tag and filter parts:** `CheckRow` is a checkbox row (a filled box when checked, no check glyph; owner
  pick 2026-12-10; optional `content` drawn in place of the label, which stays the TalkBack name); `TagChip` /
  `TagChipRow` draw a tag as a coloured pill as wide as its name (one line; pills that do not fit become
  `+N`, and the first pill always stays, cut with an ellipsis when even it does not fit); `Chip` has a removable variant (the selected look, a
  trailing `×`, role `button`, `removeLabel`); `DayCell` (`mobile/src/ui/DayCell.tsx`) is the filter
  sheet's 48 dp day button. Sensor: `mobile/src/ui/CheckRow.test.tsx`, `TagChip.test.tsx`,
  `TagChip.fit.test.tsx`,
  `Chip.toggle.test.tsx`, `DayCell.test.tsx` (its states and its picked-cell contrast).
- **A 4 dp grid; every spacing and size number comes from `tokens.ts`** (`space`, `size`, `touch`,
  `control`; a literal 0 is allowed). Sensor: `mobile/eslint.config.mjs` (`no-restricted-syntax`).
- **Every colour is a role in `mobile/src/ui/palette.json`**, the owner's palette 2, Geist Mono (dark
  and light) plus `ok` (the green Connected dot, a status colour only, from the connection-state
  mockups); `tokens.ts` reads its colours from that file and holds none of its own. A hex literal
  anywhere else is a lint error. Sensor: `mobile/eslint.config.mjs`, `mobile/src/ui/palette.test.ts`
  (tokens equal the file, same roles in both sets, every value a colour) and `contrast.test.ts`.
- **Text contrast is at least 4.5:1, and 3:1 for large text, icons and outlines**, in both sets.
  Gold on the light ground is only 1.6:1, so the Needs you ring, card border and tab indicator use `needsInk`.
  Sensor: `mobile/src/ui/contrast.test.ts` (every text/background pair a primitive draws).
- **Tag colours sit beside gold, one set per `TAG_COLORS` name** (`tag<Name>Fill`, `tag<Name>Border`,
  `tag<Name>Text` in `palette.json`, found by `tagColorRoles`, `mobile/src/ui/tagColors.ts`): text on its
  fill is at least 4.5:1 and the border at least 3:1 on every ground a chip sits on, in both sets. Sensor:
  `mobile/src/ui/contrast.tags.test.ts`.
- **Text follows the system font size: `allowFontScaling` is never turned off.** Type roles are the
  M3 scale in `tokens.ts` (`type`). Sensor: `mobile/eslint.config.mjs`.
- **Status is told by shape and ring colour as well as the word** (`StatusMark`): Needs you and
  Working are both open rings and differ by colour (gold `needsInk`, blue; owner's pick, 2026-12-04);
  the Needs-you card's 2 dp `needsInk` border and its section header carry it apart, and the
  status word is shown on every card and row. Idle is a ring with a bar. Two exceptions, colour only
  (too small for a shape or a word): the workspace switcher's corner dot (`IconButton` `dot`), whose
  TalkBack name says the status in words, and the workspace sheet's `CountPill` (mark and number),
  whose row's TalkBack name says the counts in words (`WORDS.workspaceCounts`). While the desktop does not answer, the list
  shows no sessions at all, so no status is drawn as live. Sensor: `mobile/src/ui/StatusMark.test.tsx`,
  `mobile/src/ui/contrast.test.ts`.
- **Motion is lively, and every number is a `motion` token** (`tokens.ts`; owner's pick 2026-12-04,
  `docs/ux/look.md`). Press scale on `Button`, `IconButton`, `ListItem` and `NeedsCard`; cards stagger in
  on the list's first show and a new Needs-you card pops; pull-to-refresh is `PullScroll` and
  `PullIndicator`, never `RefreshControl`; a new screen slides in by direction and every old screen
  fades out. Sheets (`Dialog`) and screens never overshoot. **The press hold:** while a finger is down on
  the list, no card moves. While a pull pushes the list down, no card runs its move animation (`PullScroll`
  `onMovingChange`): each would chase every frame's new place and trail the indicator. Reduced motion: springs keep `ReduceMotion.System`, `Dialog` unmounts at
  once, the pull indicator still follows the finger but does not spin, and the
  activity dots do not jump. No RN `Animated`, no
  `ReduceMotion.Never` or `Always`, `withRepeat` only in `PullIndicator` and `ActivityDots`. Haptics only the pull armed (Light), Allow
  and Deny (Medium) and a launch that succeeded (Success), all in `mobile/src/ui/haptics.ts`; no other
  press vibrates. Sensor:
  `mobile/src/ui/motion.guard.test.ts`, `mobile/src/ui/tokens.motion.test.ts`,
  `mobile/src/screens/SessionListScreen.motion.test.tsx`, `mobile/src/ui/Dialog.test.tsx`.
- **`design/phone-ui.pen` is the component library:** one component per primitive in `mobile/src/ui/`,
  light and dark, icons in `design/assets/icons/`. A change to a primitive's look updates its
  component in the same change. Prose only.
- **Pressed and focused states are an M3 state layer** (the content colour at 10 % over the
  container, `stateLayer`). Prose only.
- **Edge-to-edge:** content draws under the system bars and the top bar pads the status bar inset
  (`useSafeAreaInsets`). Prose only.
- **Back is the plain Android back, not predictive back:** `app.json` keeps
  `predictiveBackGestureEnabled` off. With it on, Android 13 to 15 never calls `onBackPressed`, and
  React Native 0.88 adds its own back callback only on API 36, so `useBack` never ran and back left
  the app. Sensor: `mobile/src/appConfig.test.ts`. A screen or sheet that handles back says so
  (`useBack`, `Dialog.onDismiss`); a handled back never leaves the app. Prose only.
- **Every control has a TalkBack name.** `IconButton`, `KeyButton` and `Switch` require a `label` or
  `name`, `Button` falls back to its label, and Allow and Deny say which key they send. Sensor:
  `tsc` (the props are required) and `mobile/src/terminal/ExtraKeys.test.tsx`.
- **Allow and Deny show only while the session is `NeedsPermission` and its pending tool is not
  `AskUserQuestion`.** Sensor: `mobile/src/screens/sessionModel.test.ts`.
- **Connection states have one look each** (owner picks, device pass): Connected is a pill in the top
  bar, only its dot in a compact window (under `windowClass.mediumMin`, so the workspace name keeps
  the room) (green is a status colour only, and no connection state is blue; blue is the Working status); a state that blocks until the phone acts
  (removed, update, bad address) is a full page with one big action, except update, which has none
  (no app updates from the phone: the page names the older app, from the desktop's version in its
  `welcome` frame: `Update the desktop app` or `Update the phone app`); a passing one (no answer,
  refused, connecting) is the compact banner card with `Try again`. Sensor:
  `mobile/src/screens/connectionNotice.test.ts`, `mobile/src/screens/connectionNotice.updateApp.test.ts`.
- **The phone never submits on its own.** An upload only adds its path to the compose box; only
  the box's Send types `<paths> <text>` and then Enter (two `input` frames), and a path with
  whitespace is wrapped in double quotes. Sensor: `mobile/src/screens/TerminalScreen.compose.test.tsx`,
  `mobile/src/screens/composeModel.test.ts`.
- **Every action ends in visible feedback**: a running one is `busy` and not pressable again, a
  failed one shows one `Banner` line from `REMOTE_TERMS` (`useAction`). Prose only.
- **Past sessions (`PastSessionsScreen`) opens a record by id only** and shows the terminal on the phone;
  the desktop's active workspace and focus never move. A row is `busy` or `disabled` through
  `ListItem` while an Open runs. Each row also has a `Read` button (TalkBack `Read: <name>`): it opens
  `PastChatScreen`, the record in the Chat view (read once, no live updates; `Open` sits in that
  screen's top bar and resumes the record through the same path as the row's Open). Prose only.
- **`SegmentedButton` (`ui/`) is the one two-or-three-way switch** (the terminal screen's
  `Chat` / `Terminal`): a full-width rounded `surfLo` track, the selected tab a `secondaryCtr` pill
  (no check mark; owner pick 2026-12-17, "rounded track"). A tab's optional icon
  (`size.iconSmall`, `onVar` like the app's other icons) sits before its word; the selected word is
  `onSecondaryCtr`, the others `onVar`. Each tab is `size.compact` high, a TalkBack `radio` whose
  `hitSlop` reaches 48 dp; pressing the selected one changes nothing. The pill slides to the new
  tab with `motion.springSettle`, no bounce (placed without motion the first time). A tab has no
  pressed fill (the one exception to the M3 state layer, owner 2026-12-18): only the pill lights a
  tab. Sensor:
  `mobile/src/ui/SegmentedButton.test.tsx`, `mobile/src/ui/SegmentedButton.icons.test.tsx`,
  `mobile/src/ui/SegmentedButton.slide.test.tsx`, `mobile/src/ui/SegmentedButton.press.test.tsx`.
- **The Chat view (`mobile/src/chat/`) covers the terminal; it never replaces it.** A terminal opens in
  Chat; `Terminal` is one tap away.
  - Chat writes to claude only through two rpcs, never an `input` frame: `chat.send` (the message box and
    `Try again`) and `chat.stop` (`Stop`). Main decides both (ADR 0006). The Chat keyboard never resizes the
    terminal underneath. While the card is `NeedsPermission` the box takes no typing and says
    `Answer Claude first.` in gold; a typed text is kept.
  - **The message box (`ui/MessageBox`, owner's mockups 2026-12-23)** is one rounded box (`shape.xl`): the text on
    top, small round `ActionButton`s (36 dp drawn, 48 dp touch) bottom right. `Send` is always there, grey
    until the text can go; `Stop` stands left of it only while `Working`. The text grows to 6 rows and to at
    most a third of what the keyboard leaves of the layer, then scrolls; a row's height comes from the platform's
    layout, never `lineHeight * fontScale`. Sensor: `mobile/src/ui/MessageBox.test.tsx`,
    `mobile/src/chat/ChatLayer.test.tsx`, `mobile/src/chat/ChatInput.test.tsx`.
  - For `STOP_ARM_MS` after the card turns Working on this screen a press on `Stop` does nothing, and it
    looks as usual. Sensor: `mobile/src/chat/StopButton.test.tsx`.
  - **A sent message is a pending bubble at once** (`PendingBubble`): the prompt bubble's shape with an outline and
    no fill, its state under it: `Sending`, `Queued` (only for a text in the page's `queued`), `Not sent` with
    `Try again` (none when the text may still be in Terminal) and its reason, `No answer. It may have arrived.` It keeps
    the text; nothing is sent again by itself. A tap puts the text back in the box only for `Not sent` and for `No
answer` not labelled `Queued`: a message claude has is never taken back. Sensor:
    `mobile/src/chat/pending.invariant.test.ts`, `mobile/src/chat/chatTail.invariant.test.ts`.
  - A text in a box as wide as the text (a bubble, the lines under it) sets `Text`'s `hug`: without its slack
    Android now and then breaks the last word off. Sensor: `mobile/src/ui/Text.hug.test.tsx`.
  - Every look at the page's `queued` goes through `mobile/src/chat/queuedText.ts`: claude trims a queued text.
    Sensor: `mobile/src/chat/chatInputStore.pending.test.ts`.
  - **The dots (`ui/ActivityDots`) move only with proof** (ADR 0007): `chat.activity` under `CHAT_QUIET_MS`. Then
    they stand still and faded with `Nothing new for …`; with no answer from main, still and faded with no line. Under
    reduced motion proof is still dots that are not faded.
    No dots when disconnected or not `Working`. A message sent while claude works, and every `Queued` one, sits below them. Sensor:
    `mobile/src/chat/chatTail.invariant.test.ts`.
  - **No `Terminal` button inside Chat:** the `Chat` / `Terminal` switch is the only way over, and the top bar's
    subtitle is the only status line. Sensor: `mobile/src/chat/noTerminalButton.invariant.test.tsx`.
  - The Chat layer makes its own room for the keyboard (`useKeyboardRoom`); the screen's
    `KeyboardAvoidingView` is off in Chat. Sharing a file to the app opens that terminal in Terminal
    mode, where the compose box is. Sensor: `mobile/src/screens/TerminalScreen.chatKeyboard.test.tsx`,
    `mobile/src/screens/shareFlow.chatMode.test.ts`.
  - In Chat mode the Chat layer (view, notice, box) is opaque over everything below the
    switch.
    The terminal under it stays mounted and attached at its size (pointer events off, hidden from
    TalkBack), so its `view`, and so the desktop pty size, never changes by a mode switch.
  - While Chat shows, input is blocked at `send` (`TerminalScreen`), and switching to Chat closes
    the compose box's keyboard and sends the terminal page a `blur` (`TerminalView` `covered`), so
    no key reaches the pty. An attach pick that lands while Chat shows switches to Terminal, where
    its progress and failure show. Allow and Deny do not show in Chat. Sensor: `mobile/src/chat/ChatView.readOnly.test.tsx`.
  - Known limit (owner accepted, 2026-12-17): after `/clear` the card keeps the old session id
    until the new id's first hook, which comes with the next prompt (`session-engine.md`, ST-7).
    Until then Chat shows the old conversation; it follows once the card takes the new id. Prose only.
  - `Show more` loads the page before the held items; a new item while the list is scrolled up keeps
    it still and shows a `New messages` chip that scrolls down.
  - A chat item draws with `View`, `Text`, `ScrollView` and `Pressable` only (a locked test pins it,
    `ChatBlocks.test.tsx`; `Image` is allowed too). So `CopyButton` is a plain `Pressable` + `Text` with the look of
    `Button`'s `text` variant: the one exception to "buttons are the `Button` primitive", because
    `Button` wraps its `Pressable` in an Animated view for the press scale.
  - An answer ends in a toolbar on the left (owner, 2026-12-17, like the Claude app's row under an
    answer); Copy is its first tool, its icon before the word, `size.compact` high with `hitSlop`
    up to 48 dp. Chat prose uses the `chatBody` type role (`bodyLarge` with a 26 sp line), and items
    sit `space.xxl` apart. Sensor: `mobile/src/chat/ChatItemView.toolbar.test.tsx`.
  - A link opens only from the link sheet, for `http` and `https` only; when no app takes it the
    view shows one line, `Could not open the link.` (`LinkSheet`), like a failed copy's line.
- **Words:** new words go in `src/shared/copy/remoteTerms.ts`; words the desktop already types by
  hand stay in `mobile/src/copy.ts` (`DESKTOP_WORDS`), because the desktop's
  `copyTerms.guard.test.ts` keeps them out of `REMOTE_TERMS`. A screen never types a word. Prose only.
