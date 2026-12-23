---
paths:
  - 'src/renderer/src/terminal/**'
  - 'src/main/pty/**'
---

# Rule: xterm / terminal rendering

## Canonical example

```tsx
// xterm owned IMPERATIVELY via refs — never useState, never the store.
const containerRef = useRef<HTMLDivElement | null>(null)
const termRef = useRef<Terminal | null>(null)

useEffect(() => {
  const container = containerRef.current
  if (!container || termRef.current) return // create exactly once
  const term = new Terminal({ convertEol: false })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.open(container)
  try {
    term.loadAddon(new WebglAddon())
  } catch {
    /* canvas/dom fallback */
  }
  termRef.current = term
  const doFit = () => {
    const c = containerRef.current
    if (!c || c.clientWidth === 0 || c.clientHeight === 0) return // non-zero before fit()
    fit.fit()
    window.pty.resize(term.cols, term.rows) // renderer computes, main resizes PTY, then reflow
  }
  return () => {
    term.dispose()
    termRef.current = null
  }
}, [])
```

## Rules

- **Refs only**, never `useState` or Zustand (SM-C2).
- **Non-zero container before `fit()`** (0×0 corrupts sizing). Send new dims to main on every fit.
- **Kept-alive terminals: `visibility: hidden` on the WHOLE frame**, never `display:none` (breaks
  `fit()`) and never just the inner host (each frame paints opaque `bg-terminal`; a later hidden
  frame covers the active one — the blank-2nd-terminal bug).
- **Hidden terminals also move off-screen** (`translate: -200vw 0` on `.hidden` and
  `App.module.css` `.viewLayer[data-active='false']`). WebGL never clears a canvas that is never
  shown, so output stacks; off-screen lets xterm's IntersectionObserver pause and full-refresh.
  Guarded by `terminalRules.test.ts`.
- `convertEol: false` — the PTY owns newlines.
- **The pty cwd is normalized** (`path.resolve`) at the one spawn call in `terminalManager.ts`:
  node-pty copies cwd into `env.PWD`, and a stored trailing `/` made bash's `\W` print nothing.
- **Main owns the pty; a window only reads it.** A pty spawns in main (`hub.launchAndSpawn`, or
  `CH.terminalOpen` for a dead session terminal and for plain shells), with no reader needed, and
  ends only on Archive, Delete, claude exiting or quit. `terminalManager` fans output to its sinks:
  `attach` and `detach` add and remove a window's reader and never spawn or kill. So
  `CH.terminalStop` from a session terminal's unmount only detaches that mount's sink (named by its
  `openToken`); a plain shell (companion, `#terminals` host) still dies with its pane. A reader
  that never acks pauses the pty, so a sink whose port closes is dropped. Never kill a session pty
  or archive a card from an unmount. Sensor: `src/main/pty/terminalManager.attach.test.ts`,
  `src/main/ipc/terminalOpenCases.test.ts`.
- **A guarded send (scripted or the phone's Chat) writes past the input observer**
  (`terminalManager.writeSend`): its Enter is
  never an approval or interrupt key, nor an operator write. Every other write goes through
  `onInput` (`terminalInputHooks`), which notes the time in `pty/operatorInput.ts` (memory only,
  never the bytes; a chunk that is exactly a focus report, `ESC[I` / `ESC[O`, is not counted;
  `onEnded` drops the entry). Sensor: `src/main/pty/terminalManager.writeSend.test.ts`,
  `src/main/ipc/terminalEvents.operatorInput.test.ts`.
- **A reload gets its board and terminals back from main.** On every load of the page the window's
  view (`hub/windowView.ts`) sends `CH.watchSnapshot` (the cards and the live session terminals,
  with label, workspace and session binding), then `CH.watchStatus`; a crashed renderer is
  reloaded (at most 3 times in 60 s; past that cap the window stays dead until the app restarts).
  The view is built before the page loads, so the first load gets a snapshot too. The preload holds
  the latest snapshot until the renderer subscribes, and queues the board deltas and launch pushes
  that follow it (cleared by a newer snapshot, flushed after the snapshot is handed over);
  `boardStore.applyWatchSnapshot` replaces the board and registers each missing terminal, and
  never moves focus. Plain shells and shell companions are not in the snapshot: after a reload they
  live on with no reader and re-attach when re-opened, or end with their parent. A re-attached
  terminal gets its screen back as a snapshot (the next bullet). Sensor:
  `src/main/hub/windowView.reload.test.ts`, `src/preload/watchSnapshotHold.test.ts`,
  `src/main/window/createWindow.hub.test.ts`,
  `src/renderer/src/stores/boardStore.snapshot.test.ts`,
  `tests/e2e/reloadKeepsTerminals.e2e.ts`.
- **A session terminal stopped by a caller that is not the window is pushed to it.** The desktop's own
  Archive and Delete clear the renderer's terminal entry after their IPC; a phone Archive or Delete
  (the remote and HTTP command context, `createSessionService`) never passes through the renderer, so
  `hub.terminalGone` pushes `CH.launchTerminalGone` and the renderer drops the entry and the pin
  (`terminalGone` in `lib/sessionExit.ts`; a pin alone keeps a pane mounted). Sensor:
  `src/main/hub/sessionHub.terminalGone.test.ts`, `src/main/sessions/sessionService.remoteGone.test.ts`,
  `src/renderer/src/lib/sessionExit.terminalGone.test.ts`, `tests/acceptance/phoneExit.scenario.ts`.
- **One pty, many sinks, a snapshot on attach.** `terminalManager` writes every pty chunk to a
  headless xterm (the mirror, `pty/terminalMirror.ts`, 500 lines of scrollback), then posts it to
  each live sink (`pty/terminalSinks.ts`). A sink attached to a terminal that has printed is
  registered buffering, the mirror is flushed, and it gets `{type:'snapshot'}`
  (`@xterm/addon-serialize`), then every later chunk once; `EmbeddedTerminal` resets, writes and
  acks the snapshot, which counts as one chunk of flow control. Only a window sink may pause the
  pty; a remote sink never does: past 1 MiB of socket backlog it stops posting and, below 64 KiB,
  gets a fresh snapshot (`code=remote_sink_resync`, `pollSinks`). The mirror is resized with the
  pty and the resize is queued behind earlier writes. Never replay raw bytes instead (a replay can
  start inside an escape sequence). Sensor: `src/main/pty/terminalManager.fanout.test.ts`,
  `src/main/pty/terminalSinks.test.ts`, `src/main/pty/terminalMirror.test.ts`,
  `src/renderer/src/terminal/EmbeddedTerminal.snapshot.test.tsx`,
  `tests/e2e/reloadKeepsTerminals.e2e.ts`.
- **The mirror is also read as cells.** `readScreen()` gives the viewport of the active buffer
  (character + dim flag per cell), the cursor and `cursorHidden` (`null` after `dispose`); call it
  from a `flush` callback. The input-line reader (`send/inputLine.ts`) reads it for the guarded send (both doors), the phone's
  room check and Stop;
  the reader is tested on real claude captures in `send/__fixtures__/<major.minor>/`. Sensor:
  `src/main/pty/terminalMirror.readScreen.test.ts`, `src/main/send/inputLine.test.ts`,
  `src/main/send/inputLine.named.test.ts`, `src/main/send/testedClaude.named.guard.test.ts`,
  `src/main/send/inputLine.views.test.ts`.
- **Size ownership: the phone owns a pty's size while it views that terminal.** The owner is derived
  in main from the hub's remote viewer (`hub.setRemoteViewer`, spec 2026-11-25 §4): the phone while
  the viewer's terminal is this one (its cols×rows), the desktop otherwise. `CH.terminalResize`
  always records the desktop's size (`terminalManager.resize`, and the hub's `lastDesktopSize`) and
  resizes the pty and mirror only while the desktop owns it; an owner change (`refreshSizeOwners`)
  resizes both and pushes `CH.terminalSizeOwner` (validated at source; a window that mounts while
  the phone owns is told again on attach: `sizeOwnerReplay`, `terminalEvents.test.ts` cover the
  decision; `tests/acceptance/sizeHandoff.scenario.ts` reloads the page while the phone owns the
  size and fails if the open handler's call is removed). While the phone owns,
  `EmbeddedTerminal` takes the phone's cols×rows (the ONE local `term.resize(`, in the
  phone branch of the `onSizeOwner` callback, after main resized the pty; `terminalRules.test.ts`
  pins it there and nowhere else), shows `Sized for phone` above it, centers it and scrolls inside
  the pane; its ResizeObserver keeps reporting the size the pane could fit (`proposeDimensions`),
  never `fit()`. Typing never moves ownership. Sensor: `src/main/pty/sizeOwner.test.ts`,
  `src/renderer/src/terminal/EmbeddedTerminal.sizeOwner.test.tsx`; the CSS (centered, scrolls) is
  checked by a drive (`.claude/rules/run-app.md`), `tests/acceptance/sizeHandoff.scenario.ts` for
  the handoff.
- **Every key reaches the terminal.** No app menu; a new `before-input-event` `preventDefault`
  steals the key from claude (only one allowed: dev F12).
- **App takes no key typed into the terminal** (R1): App keydown returns on
  `isInsideTerminal(e.target)` (`lib/terminalFocus.ts`) — don't rely on xterm's
  `stopPropagation`. Test keys on xterm's helper textarea AND `.xterm` root
  (`App.terminalKeys.test.tsx`). R10: the visible terminal takes focus on every switch
  (`takeFocus`); a hidden one never does.
- **Links open in the OS browser** (`terminalLinks.ts`): one activator for `linkHandler` (OSC 8)
  and `@xterm/addon-web-links`; Ctrl/Cmd+click → `window.links.openExternal` →
  `CH.linkOpenExternal` → `externalLinks` gate (http/https) → `shell.openExternal`. Without
  `linkHandler` xterm uses `confirm()` + `window.open()`. **`createLinkClickGuard`** takes the
  gesture mousedown/mouseup in the CAPTURE phase so claude's mouse reporting doesn't open it twice.
  Main denies all `window.open` and navigation (`installLinkGuards`). Never log a URL.
  **File paths are links too** (`terminal/pathLinks.ts`): an xterm link provider finds path-looking
  tokens on a line, asks main which are existing files (`CH.pathCheck`, one call per line) and
  underlines only those; the same Ctrl/Cmd+click sends the text it saw (`CH.pathOpen`). Main
  resolves it against its own record of the terminal's folder (`links/filePaths.ts`), opens it with
  the OS default app, and shows a runnable file in its folder instead (`fs/runnable.ts`, T-D16).
  Never log a path.
- **WebGL is ON** (canvas/dom fallback). The smoke gate requires `webglActive`. It was off
  2026-08-03→09-22 after `amdgpu` shader faults in our GPU process blanked every terminal; host now
  renders on the NVIDIA dGPU. **If terminals blank again: `journalctl -k | grep -E "amdgpu|NVRM"`**
  — a fault naming `claude-watcher` ⇒ re-add `app.disableHardwareAcceleration()` +
  `disable-software-rasterizer`.
- **Keep context-loss recovery:** `onContextLoss` → dispose → `doFit()` → `clearTextureAtlas()` →
  `refresh(0, rows-1)` (fallback paints only dirty cells, so without it the terminal looks dead).
  Guarded by `EmbeddedTerminal.webgl.test.tsx`.

Not applicable: tmux, WebSocket transport, multi-window sharing. This app = one node-pty per
terminal with one or more readers (sinks), one window, Electron IPC. Prose only.
