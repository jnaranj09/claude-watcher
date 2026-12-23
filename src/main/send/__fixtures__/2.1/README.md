# claude 2.1 captures for the input-line reader

Raw pty output of a real claude, replayed by `../../inputLine.test.ts` into a headless mirror
(`createTerminalMirror(120, 40, 500)`) and read with `readInputLine`.

- claude: **2.1.354** (Claude Code), the one installed on 2026-12-21. The folder is named by
  major.minor, as `SEND_TESTED_CLAUDE` lists it.
- Size: **120 columns × 40 rows**, `TERM=xterm-256color`.
- Made with Python `pty.fork` driving `claude` in a throwaway folder `/tmp/cw-spike/work`, so no
  home path, user name or internal name is inside. Each file is every byte claude wrote from its
  start up to the moment named below (it replays to that screen).
- Edits after capture, made only inside printable text runs (escape sequences untouched), each
  with a placeholder of the same cell width so every screen keeps its layout:
  - the remote-control link (an OSC 8 hyperlink, not drawn) has its session id replaced with
    `session_REDACTED`;
  - account text is redacted: the plan name (`Claude ---`), the model and effort (`Model`), the
    status line's usage limits (`usage-limits: --`) and the clock in `done …` lines (`00:00`).

  Replayed, the box rows, the cursor and the reader's result are the same before and after.

- Text is pasted as a bracketed paste (`ESC[200~ … ESC[201~`); Ctrl+U (`\x15`) clears the line.

| File                    | What it is                                                                                                                                                                                                                                                                           | Reader                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `placeholder.bin`       | Fresh start (`--permission-mode default`): the box shows the dim placeholder `Try "refactor <filepath>"`.                                                                                                                                                                            | `empty`                           |
| `empty.bin`             | After a draft was cleared with Ctrl+U. On 2.1.354 Ctrl+U redraws the dim placeholder, so this screen looks like `placeholder` (the footer says `ctrl+y to paste deleted text`). The truly blank box (`❯` and nothing after it) is covered by `working-empty` and `marker-in-output`. | `empty`                           |
| `suggested-prompt.bin`  | After one model turn (a Write of `hello.py`, default mode): claude's suggested next prompt `run hello.py` is drawn dim in the box.                                                                                                                                                   | `empty`                           |
| `draft.bin`             | `hello draft` pasted, not sent.                                                                                                                                                                                                                                                      | `draft` `hello draft`             |
| `multiline-draft.bin`   | `line one\nline two` pasted: two box rows, the second starts with two spaces.                                                                                                                                                                                                        | `draft` (`line one` / `line two`) |
| `working-empty.bin`     | 0.7 s after sending a prompt: claude is Working (`Churning…`, footer `esc to interrupt`), the box is drawn and empty.                                                                                                                                                                | `empty`                           |
| `permission-dialog.bin` | A Bash permission prompt (`touch made.txt`, default mode): no input box, cursor hidden.                                                                                                                                                                                              | `absent`                          |
| `dialog-with-draft.bin` | The same prompt, then `later please` pasted: a box opens under the dialog with `Send or clear your message to answer` right above it.                                                                                                                                                | `dialog`                          |
| `slash-list.bin`        | Bare `/cost` pasted: a suggestion list under the box, `❯ /usage (cost)` first.                                                                                                                                                                                                       | `draft` `/cost`, `suggestionList` |
| `shell-mode.bin`        | `!echo hi` pasted: the box's prompt character is `!` (shell mode).                                                                                                                                                                                                                   | `absent`                          |
| `marker-in-output.bin`  | After a model answer whose first line is `esc to cancel`, followed by 11 more lines, so the words sit 15 rows above the empty box (outside the 8 rows the reader checks).                                                                                                            | `empty`                           |
| `ours-pasted.bin`       | `/pm claim 3` pasted, not sent: a slash command with an argument draws no list.                                                                                                                                                                                                      | `draft` `/pm claim 3`             |

## Phone sizes (`phone/`)

Replayed by `../../roomCheck.test.ts`: the room check and the reader at the sizes a phone gives.

- claude: **2.1.356**, **45 columns** × 12, 20 and 40 rows (the file name ends in the size), same
  recipe, started with `--model haiku` in `/tmp/cw-spike/phone`.
- One session per size: the files of a size are cumulative, in the order of the rows below.
- Redacted the same way. The effort also shows as `-----`, and this status line's usage limits and
  clock as `--%`, `00:00`, `---`.

| File                  | What it is                                                                                                                                 | Reader                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `placeholder-*`       | Fresh start: the dim placeholder in the box.                                                                                               | `empty`                           |
| `short-*`             | `fix the login test` pasted.                                                                                                               | `draft`                           |
| `empty-*`             | After that draft was cleared with Ctrl+U: the footer gains the `ctrl+y to paste deleted text` row.                                         | `empty`                           |
| `long500-*`           | 500 characters (`word000 word001 …`) pasted after another Ctrl+U. At 12 and 20 rows the box's top border has scrolled off.                 | `draft` at 40 rows, else `absent` |
| `permission-dialog-*` | A Bash permission prompt (`touch made.txt`), never answered.                                                                               | `absent`                          |
| `long500-fresh-45x20` | Its own session: the 500 characters pasted right after the start. The footer is one row shorter than in `long500-45x20`, and the box fits. | `draft`                           |

## Named sessions (`named/`)

The app starts every session with `-n <name>`, and claude then draws the name in the box's top
border: `──── my-session ─`. Replayed by `../../inputLine.named.test.ts` at the size the file name
ends in.

- claude: **2.1.356**, same recipe, started with `--model haiku --permission-mode default -n <name>`
  in `/tmp/cw-spike/named`. Redacted the same way, and the model name shows as `Model ---`.
- Files are `<name>-<screen>-<cols>x<rows>.bin`. One session per name and size: its files are
  cumulative, in the order of the second table.

| Name      | `-n`                                                | Top border                                     |
| --------- | --------------------------------------------------- | ---------------------------------------------- |
| `short`   | `my-session`                                        | `──── my-session ─`                            |
| `long`    | 60 characters                                       | in full at 120 columns, cut with `…` at 54     |
| `emoji`   | `fix ─ login 🚀`                                    | two blanks after the emoji in our mirror       |
| `onedash` | 50 characters, 54 columns                           | `─ name ─`                                     |
| `nodash`  | 51 characters, 54 columns: the widest drawn in full | ` name ─`, no `─` at the left                  |
| `widecut` | 30 emoji, 54 columns                                | ` 🚀 🚀 … ─`, cut with `…`, no `─` at the left |

| Screen              | What it is                                                                       | Reader   |
| ------------------- | -------------------------------------------------------------------------------- | -------- |
| `empty`             | Fresh start: the dim placeholder in the box.                                     | `empty`  |
| `short`             | `hello there` pasted.                                                            | `draft`  |
| `long500`           | 54 columns only: after Ctrl+U, the 500 characters of the phone captures.         | `draft`  |
| `working-empty`     | 0.8 s after sending a Bash prompt: the box is drawn and empty.                   | `empty`  |
| `permission-dialog` | The Bash permission prompt, never answered. Its last row is a named rule.        | `absent` |
| `dialog-with-draft` | The same prompt, then `later please` pasted: a named box opens under the dialog. | `dialog` |

claude's width for an emoji is 2 and our mirror's is 1: the blank it leaves sits before the last
`─`, which stays in the last column. The same holds for flags, ZWJ and `⚠️` names (checked, not
kept as captures).

## Other views (`views/`)

Screens a send must not take for the session's box. Replayed by `../../inputLine.views.test.ts` and
`../../guardedSend.operatorDoor.test.ts`.

- claude: **2.1.357**, same recipe (`--model haiku --permission-mode default -n my-session`), in
  `/tmp/cw-spike/named` and, for the trust question, in a new folder per size. Redacted the same
  way; the model and effort of new sessions show as `Model --` and `------`.
- One session per file.

| File              | What it is                                                                                                                 | Reader                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `trust-*`         | The trust question, before any answer: one full rule, `❯ No, exit` under it, no box.                                       | `absent`                                    |
| `agents-view-*`   | Left arrow on an empty box (`← for agents`): the agent view's own box. Its placeholder is grey, not dim.                   | `draft` `describe a task for a new session` |
| `subagent-view-*` | A running subagent's view (↓, ↓, Enter, then ↑ ↑ back into the box): a named box with the dim `Message @general-purpose…`. | `absent`                                    |
| `elicit-form-*`   | An MCP server's input form (a text field and an enum), made by a throwaway stdio server; never accepted. See below.        | `absent`; `late-draft`: `dialog`            |
| `elicit-url-*`    | The same server asking to open a link.                                                                                     | `absent`; `late-draft`: `dialog`            |
| `question-*`      | claude's own question menu (`AskUserQuestion`), never answered. See below.                                                 | `absent`                                    |

The form captures were started with `--strict-mcp-config --mcp-config <file> --allowedTools
mcp__asker__ask` in `/tmp/cw-spike/elicit`. `open` is the form as it appears, `typed` with text in
the field, `enum`, `enum-open` and `buttons` with the focus further down. `late-draft` had a draft
typed before the form arrived: the form is drawn above the box and reads `dialog`. `late-cleared` is
that screen after Ctrl+U: the box goes away. `elicit-url-late-draft` is the link form over a draft,
and reads `dialog` too.

The question captures were made in `/tmp/cw-spike/work` with `--strict-mcp-config` and remote
control off (`--settings '{"remoteControlAtStartup":false}'`), as were the URL and 54-column draft
ones. `menu` is the menu as it opens, `other` with its free-text row focused, `typed` with a text in
that row.

A new claude minor gets its own folder of the same captures before it joins `SEND_TESTED_CLAUDE`
(guard: `../../testedClaude.guard.test.ts`).
