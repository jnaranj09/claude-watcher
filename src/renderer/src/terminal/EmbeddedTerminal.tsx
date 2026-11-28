// Story 3.1 (FR-10) — the embedded-terminal React component (xterm owned IMPERATIVELY).
//
// This is where `.claude/rules/terminal.md` becomes load-bearing for the FIRST time. The
// xterm instance lives in REFS — NEVER React `useState`, and NOT in the Zustand store (it is
// imperative external state; SM-C2 / state.md). A board re-render must never recreate it.
//
// Structure COPIED from the proven Story-0.1 `SmokeCockpit.tsx` (refs + FitAddon + WebGL +
// ResizeObserver → doFit → resize-main-first, 0×0 guard, dispose-on-unmount), with the four
// deltas the story mandates:
//   (1) ADD `convertEol:false` (SmokeCockpit omits it — the PTY owns newline semantics;
//       deferred-work.md item) — let the PTY own newlines.
//   (2) THEME from the Story-1.3 `xtermTheme` token object (UX-DR2 one-theme-source) — NOT a
//       hand-authored ANSI palette, NOT SmokeCockpit's hardcoded `{background,foreground}`.
//   (3) `fontSize` from the Story-2.4 persisted `terminalFontSize` (selectTerminalFontSize) —
//       operator-adjustable; a change re-applies to the LIVE terminal (set options.fontSize +
//       re-fit()), never recreates it.
//   (4) bytes ride the transferred MessagePort (window.terminal.open's `port` arg), NOT
//       window.pty: `term.onData → port.postMessage({type:'input'})` (keystrokes) and
//       `port.onmessage → term.write(data, ackCallback)` (output + the renderer-ACK that drives
//       main's flow control). The lifecycle/control (open/resize/stop/exit) rides the typed
//       window.terminal.* bridge.
//
// terminal.md rules obeyed EXACTLY: create-exactly-once (`if (!container || termRef.current)
// return`); non-zero container BEFORE fit() (guard clientWidth/clientHeight===0 and bail);
// resize ordering = renderer fit() computes cols/rows → main resizes the PTY FIRST → terminal
// reflows (send dims to main on every fit; NO local term.resize() ahead of main); WebGL is the
// active renderer, canvas/dom is fallback only (on context loss: dispose addon → flip to canvas
// → surface it); kept-alive hidden uses visibility:hidden (the CSS .hidden class), never
// display:none. [Source: src/renderer/src/SmokeCockpit.tsx; .claude/rules/terminal.md;
//  src/renderer/src/styles/xtermTheme.ts; src/renderer/src/stores/settingsStore.ts]
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { TERMINAL_PORT_TAG } from '../../../shared/ipc/contract'
import { createLinkActivator, createLinkClickGuard, isMacUserAgent } from './terminalLinks'
import { createPathLinkProvider, openPathWithFeedback } from './pathLinks'
import type {
  Template,
  TerminalPortMainMessage,
  TerminalPortRendererMessage,
  TerminalExitEvent
} from '../../../shared/ipc/contract'
import {
  xtermThemeFor,
  terminalKindFor,
  minimumContrastFor,
  terminalFontFor,
  frameBackgroundFor
} from '../styles/xtermTheme'
import { useTheme, selectThemeTerminal, selectThemeColorScheme } from '../stores/themeStore'
import {
  useSettings,
  selectTerminalFontSize,
  selectTerminalScheme,
  selectExpanderKey,
  selectShellPaneRatio,
  persistSettingsPatch,
  settingsStore
} from '../stores/settingsStore'
import { clampShellRatio } from './shellPaneRatio'
import { ShellDivider } from './ShellDivider'
import { expanderChord } from '../../../shared/schemas/settings'
import { chordFromEvent } from '../shortcuts/chord'
import { ExpanderBox } from '../components/ExpanderBox/ExpanderBox'
import { useShortcuts, makeSelectVisibleShortcuts } from '../stores/shortcutsStore'
import { selectActiveWorkspaceId, useWorkspaces } from '../stores/workspacesStore'
import { TerminalContextMenu } from './TerminalContextMenu'
import { opensTerminalMenu } from './menuTrigger'
import { NewSessionButton } from '../components/NewSessionMenu/NewSessionButton'
import { Presence } from '../components/Presence/Presence'
import { Button } from '../components/Button/Button'
import { exitReasonCopy, resumeErrorCopy, type ExitInfo } from './exitReason'
import { toast } from '../stores/toastStore'
import { Callout } from '../components/Callout/Callout'
import styles from './EmbeddedTerminal.module.css'
import { dialogHoldsFocus } from '../lib/terminalFocus'
import { REMOTE_TERMS, SHELL_TERMS } from '../copy/terms'

/** Card shell pane — the companion this terminal hosts UNDER itself. */
export interface ShellPaneSlot {
  /** The companion's terminal id (`<parent>:shell`, from `shell:open`). */
  terminalId: string
  /** Shown, or hidden-but-running (kept alive off-screen, terminal.md). */
  visible: boolean
  /** R10 — the shell takes DOM focus when this turns true; a hidden pane never does. */
  takeFocus: boolean
}

export interface EmbeddedTerminalProps {
  /** The opaque per-terminal id (NOT a session id, NOT a pid — F6). Stable for this pane. */
  terminalId: string
  /** When false, the terminal is kept ALIVE but hidden (visibility:hidden, never display:none —
   *  terminal.md). Defaults to true (visible). */
  active?: boolean
  /** R10 — the terminal takes DOM focus every time this turns true (and when its port lands
   *  while it is true). claude owns every key typed into a focused terminal (R1, decision b), so
   *  a switch that leaves focus on the rail row hands the operator's next keys to the APP. The
   *  focused view passes `viewShown && active`; defaults to `active`. Never steals focus from an
   *  open dialog. */
  takeFocus?: boolean
  /** Story 6.1 — launch a NEW session from the dead pane. The focused-session surface threads
   *  App's `handleNewSession` here (native dir picker → launch → focused view — the same flow as
   *  the header button / Ctrl+N). When ABSENT (the plain-shell terminals view), the dead pane's
   *  button falls back to re-opening a fresh pty into the SAME pane (the openNonce bump). */
  onNewSession?: () => void
  /** Session templates — the dead pane's other two popover seams, threaded alongside
   *  `onNewSession` (App's `handleTemplateSession` / `handleManageTemplates` — the SAME
   *  handlers the header button uses). Mirrors `BoardProps`. Consulted only on the popover
   *  branch; the plain-shell fallback below has no App seams and ignores them. */
  onPickTemplate?: (template: Template) => void
  onManageTemplates?: () => void
  /** UX-10 — resume the conversation this (dead) terminal last ran. The caller opens it as a NEW
   *  terminal and DROPS this one (Resume replaces the dead pane). Rejects with a code on refusal,
   *  which the pane maps to copy. Absent (the plain-shell view) ⇒ no Resume button. */
  onResume?: (terminalId: string) => Promise<void>
  /** Card shell pane — `'shell'` is a card's plain-shell companion: its dead pane names a `Shell`
   *  exit and offers ONLY `Restart shell` (a re-open of the same id — main re-spawns `$SHELL` in
   *  the same folder), and its frame drops the card chrome (it sits INSIDE the parent's frame).
   *  Defaults to `'session'`. */
  variant?: 'session' | 'shell' | undefined
  /** Card shell pane — render the companion in a pane under this terminal, with the divider. Only
   *  a card's terminal ever passes it (never the nested shell itself: no recursion). */
  shell?: ShellPaneSlot | undefined
  /** Card shell pane — told whenever this terminal's dead pane shows or clears. The parent uses it
   *  to take focus back from a dead shell (only the shell's own parent passes it). */
  onDeadChange?: ((dead: boolean) => void) | undefined
}

/** The local dead-terminal state — the ONLY React state here before the clipboard feature
 *  (per-terminal pane state, AC-4). The xterm instance itself is NEVER in React state (terminal.md). */
type DeadState = ExitInfo | null

/** The exit as the pane keeps it: the signal only when one ended the process. */
function deadFrom(exitCode: number, signal: number | undefined): ExitInfo {
  return signal !== undefined && signal > 0 ? { exitCode, signal } : { exitCode }
}

/**
 * Context menu open state — the position + entry-enable flags for the Copy/Paste menu.
 * `null` means the menu is closed. This is the ONLY new React state added by the clipboard
 * feature (view-state — state.md). xterm + selection are NEVER here (stay in refs).
 */
type MenuState = {
  /** Cursor viewport x (from contextmenu event.clientX). */
  x: number
  /** Cursor viewport y (from contextmenu event.clientY). */
  y: number
  /** True when `term.hasSelection()` at the time of right-click. */
  canCopy: boolean
  /** True when `clipboard.readText()` returned a non-empty string (updated async). */
  canPaste: boolean
}

// Story 5.4 — a process-monotonic counter minting a fresh per-OPEN token for each create-effect
// run. The token disambiguates a re-open of the SAME terminalId (a StrictMode dev double-mount, or
// a dead-pane re-open): main echoes it on the port transfer so the renderer pairs THIS port to THIS open and
// never the stale (already-closed) port from the prior open — the second-order cause of the dev
// blank-terminal bug. A plain counter is enough: the token only needs to be unique among opens
// within THIS renderer; it is never persisted or shared. NOT crypto.randomUUID() — that is
// secure-context-only and is `undefined` under file:// in the packaged app (a dev-vs-prod trap);
// NOT Date.now()/Math.random().
let openTokenSeq = 0

/** Focus a terminal unless a dialog holds focus: a switch that lands while a modal is open (a
 *  notification click over the rename prompt) must not pull the operator's keys out of it. */
function focusTerminal(term: Terminal): void {
  if (dialogHoldsFocus(document.activeElement)) return
  term.focus()
}

/** A phone `New session` respawned a terminal in place: main spawned a fresh pty under the same id
 *  and pushed the correlation. Calls `reopen` when it is THIS terminal and its pane is dead. No
 *  `window.launch` (a test without the launch bridge, or one without correlations): nothing to listen
 *  to, and the returned unsubscribe does nothing. */
function onRespawnedWhileDead(
  terminalId: string,
  deadRef: { readonly current: DeadState },
  reopen: () => void
): () => void {
  const off = window.launch?.onCorrelated?.(({ terminalId: id }) => {
    if (id === terminalId && deadRef.current !== null) reopen()
  })
  return off ?? ((): void => undefined)
}

export function EmbeddedTerminal({
  terminalId,
  active = true,
  takeFocus: takeFocusProp = active,
  onNewSession,
  onPickTemplate,
  onManageTemplates,
  onResume,
  variant = 'session',
  shell,
  onDeadChange
}: EmbeddedTerminalProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const portRef = useRef<MessagePort | null>(null)
  // Size ownership (spec 2026-11-25 §4): the phone's cols×rows while it owns the pty's size, else
  // null. The ref is what the fit path reads; the state only drives the label and the layout.
  // `doFitRef` is the create effect's `doFit`, so the font and theme effects fit the same way.
  const phoneSizeRef = useRef<{ cols: number; rows: number } | null>(null)
  const doFitRef = useRef<(() => void) | null>(null)
  const [phoneSize, setPhoneSize] = useState<{ cols: number; rows: number } | null>(null)
  // The dead-terminal pane is per-terminal LOCAL state (AC-4). A nonce bumps to force a fresh
  // open() on the dead-pane fallback re-open (re-running the mount effect into the SAME pane).
  // The xterm instance and its bytes are NEVER in React state — only this small pane flag is.
  const [dead, setDead] = useState<DeadState>(null)
  const [openNonce, setOpenNonce] = useState(0)
  // Card shell pane — whether this terminal's shell companion is dead. A dead shell cannot use
  // focus (its pane holds only `Restart shell`), so claude takes it back until a Restart.
  const [shellDead, setShellDead] = useState(false)
  const shellWantsFocus = shell?.takeFocus === true
  const takeFocus = takeFocusProp || (shellWantsFocus && shellDead)
  useEffect(() => {
    onDeadChange?.(dead !== null)
  }, [dead, onDeadChange])
  // Terminal clipboard feature — context menu open/position (view-state; state.md).
  // The xterm instance + selection are NOT here: they stay in termRef/portRef (terminal.md).
  const [menu, setMenu] = useState<MenuState | null>(null)

  // The operator-controlled font size (Story 2.4). Subscribed via a NARROW selector (state.md)
  // so an unrelated settings change doesn't re-run anything heavy. A change re-applies to the
  // LIVE terminal in the second effect below (NOT a recreate). The create effect reads the
  // INITIAL value via a ref (kept current) so fontSize is NOT a recreate dependency — a
  // font-size change must never tear down + recreate the terminal (terminal.md / F3).
  const fontSize = useSettings(selectTerminalFontSize)
  // useRef(fontSize) captures the INITIAL value at mount (what the create effect reads); the
  // live font-size effect below keeps it current on every change. Never written during render.
  const fontSizeRef = useRef(fontSize)

  // Custom themes — the applied theme's terminal keys, via a NARROW selector (the object is the
  // same reference until the next push). Read through a REF at creation so the theme is NOT a
  // recreate dependency; the effect below re-applies a change on the live terminal. Same pattern
  // as fontSizeRef. `allowTransparency` is set at creation AND re-applied live (effect below).
  const themeTerminal = useTheme(selectThemeTerminal)
  const themeTerminalRef = useRef(themeTerminal)
  // Terminal colours (spec 2026-09-30) — the operator's scheme and the applied theme's own
  // scheme, read the same way: refs at creation, the live effect below on every change.
  const terminalScheme = useSettings(selectTerminalScheme)
  const terminalSchemeRef = useRef(terminalScheme)
  const themeColorScheme = useTheme(selectThemeColorScheme)
  const themeColorSchemeRef = useRef(themeColorScheme)

  // Shortcut expander — the operator's alias→phrase list, subscribed via a NARROW selector. It
  // is handed straight to the ExpanderBox (which owns its own matching), so the shortcut list is
  // NOT a dependency of the create-effect: editing a shortcut must never tear down + recreate
  // the terminal (which would dispose the pty). Same pattern as fontSizeRef. [terminal.md]
  //
  // Workspaces (Task 11) — scoped to Global + the ACTIVE workspace, not a per-terminal lookup:
  // `focusWorkspace` (boardStore) guarantees the focused terminal always belongs to the active
  // workspace, so reading the active id directly is exact and cheap on this keystroke path.
  // useShallow because makeSelectVisibleShortcuts returns a new filtered array.
  const activeWorkspaceId = useWorkspaces(selectActiveWorkspaceId)
  const shortcuts = useShortcuts(useShallow(makeSelectVisibleShortcuts(activeWorkspaceId)))

  // Shortcut expander — the ONE chord that opens the box. Read through a REF inside the key
  // handler so the settings value is NOT a create-effect dependency: changing the letter must
  // never tear down + recreate the terminal (the same pattern as fontSizeRef).
  const expanderKey = useSettings(selectExpanderKey)
  const expanderChordRef = useRef(expanderChord(expanderKey))
  /** The box is per-terminal React view-state. It is a form, not terminal state: opening it
   *  re-renders this component but never touches xterm (the terminal lives in refs). */
  const [expanderOpen, setExpanderOpen] = useState(false)
  /** Mirrors `dead` for the key handler, which must not close over React state. */
  const deadRef = useRef<DeadState>(null)
  /** Mirrors `takeFocus` for the port handler (a create-effect closure must not depend on it). */
  const takeFocusRef = useRef(takeFocus)

  // Close the box the moment attention leaves this terminal (active=false) or the pty dies. A
  // kept-alive terminal switch or a dead pane must not leave a box open over a pane nobody is
  // looking at. This ADJUSTS STATE DURING RENDER (React's documented escape hatch — "Adjusting
  // some state when a prop changes") rather than in a useEffect: an effect that unconditionally
  // calls a state setter fires a wasted extra commit after every render
  // (react-hooks/set-state-in-effect), and a REF may not be read or written during render
  // (react-hooks/refs) — so the "previous" value is tracked in STATE, exactly as the React docs'
  // own example does. Comparing against it keeps this idempotent under React's double-invoke
  // (StrictMode/dev) and fires exactly once per real transition.
  const [prevAttention, setPrevAttention] = useState<{ active: boolean; dead: DeadState }>({
    active,
    dead
  })
  if (prevAttention.active !== active || prevAttention.dead !== dead) {
    setPrevAttention({ active, dead })
    if ((!active || dead !== null) && expanderOpen) setExpanderOpen(false)
  }

  // --- Create the terminal EXACTLY ONCE per (terminalId, openNonce) + wire the port. --------
  // openNonce in the deps re-runs this on a re-open (the cleanup disposes the old terminal first).
  useEffect(() => {
    const container = containerRef.current
    // create-exactly-once: bail if no container or a terminal already exists in the ref.
    if (!container || termRef.current) return

    setDead(null)
    // A fresh terminal starts at the desktop's size; main says again if the phone still owns it.
    phoneSizeRef.current = null
    setPhoneSize(null)

    // Story 5.4 — mint THIS open's token (fresh per effect run). Captured by the port listener +
    // the open() call below so a re-open of the same terminalId pairs only ITS port, never a stale.
    const openToken = `open-${++openTokenSeq}`

    // Links open in the OS default browser on Ctrl+click (Cmd+click on macOS), never in the app:
    // OSC 8 hyperlinks through `linkHandler` (xterm's default is a browser confirm() and an
    // empty window.open), plain-text URLs through the web-links addon. Main gates the scheme.
    // The click GUARD takes a gesture click on a hovered link before xterm sees it, so claude
    // (which turns on mouse reporting) is never told about it and cannot open it a second time.
    // `activateLink` stays as the fallback for a click the guard did not take.
    const linkOpts = {
      open: (url: string) => window.links.openExternal(url),
      isMac: isMacUserAgent(navigator.userAgent)
    }
    const activateLink = createLinkActivator(linkOpts)
    const linkGuard = createLinkClickGuard(linkOpts)
    const linkHover = {
      hover: (_e: MouseEvent, uri: string): void => linkGuard.hover(uri),
      leave: (): void => linkGuard.leave()
    }

    // The ONE source for both the option and the theme's ground (the live effect re-applies both).
    const transparent = themeTerminalRef.current.allowTransparency === true
    const term = new Terminal({
      cursorBlink: true,
      linkHandler: { activate: activateLink, ...linkHover },
      // convertEol:false — the PTY owns newline semantics (terminal.md; the delta SmokeCockpit omits).
      convertEol: false,
      // A light terminal draws a Medium face (terminalFontFor); re-applied live with the scheme.
      ...terminalFontFor(terminalKindFor(terminalSchemeRef.current, themeColorSchemeRef.current)),
      // Read the INITIAL font size via the ref so fontSize is not a recreate dependency (a live
      // change re-applies in the second effect, never recreates — F3).
      fontSize: fontSizeRef.current,
      // ONE theme source (UX-DR2): the token default with the applied custom theme on top.
      theme: xtermThemeFor(themeTerminalRef.current, terminalSchemeRef.current, { transparent }),
      // A light terminal gets a contrast floor: claude's dark theme draws light 24-bit colours
      // that skip the palette, and xterm raises each one at draw time (spec 2026-09-30).
      minimumContrastRatio: minimumContrastFor(
        terminalKindFor(terminalSchemeRef.current, themeColorSchemeRef.current)
      ),
      allowTransparency: transparent
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon(activateLink, linkHover))
    // File paths: a second provider beside the URL addon, with its own click guard (a path and a
    // URL are never hovered together). Main resolves the text against this terminal's folder.
    const pathOpts = {
      check: (id: string, candidates: string[]) => window.links.checkPaths(id, candidates),
      open: (id: string, text: string) => window.links.openPath(id, text),
      toastError: (message: string) => toast.error(message),
      isMac: linkOpts.isMac
    }
    const pathGuard = createLinkClickGuard({
      open: (text) => openPathWithFeedback(terminalId, text, pathOpts),
      isMac: linkOpts.isMac
    })
    term.registerLinkProvider(
      createPathLinkProvider(term, terminalId, { ...pathOpts, guard: pathGuard })
    )
    term.open(container)
    // CAPTURE phase on the frame: runs before any xterm listener inside it.
    container.addEventListener('mousedown', linkGuard.onMouseDown, true)
    container.addEventListener('mouseup', linkGuard.onMouseUp, true)
    container.addEventListener('mousedown', pathGuard.onMouseDown, true)
    container.addEventListener('mouseup', pathGuard.onMouseUp, true)

    termRef.current = term
    fitRef.current = fit

    // Resize ordering (terminal.md): the renderer computes cols/rows via fit(), then MAIN
    // resizes the PTY FIRST, then the terminal reflows. NO local term.resize() ahead of main —
    // we send the dims to main on every fit and let the PTY drive the reflow. Guard a 0×0
    // container BEFORE fit() (fit() on a 0×0 element corrupts sizing).
    const doFit = (): void => {
      const c = containerRef.current
      if (!c || c.clientWidth === 0 || c.clientHeight === 0) return
      // While the phone owns the size the xterm keeps the phone's cols×rows: the pane only REPORTS
      // the size it could fit, which main keeps as the desktop's for when the phone lets go.
      let cols = term.cols
      let rows = term.rows
      if (phoneSizeRef.current === null) {
        fit.fit()
        cols = term.cols
        rows = term.rows
      } else {
        const proposed = fit.proposeDimensions()
        if (proposed === undefined) return
        cols = proposed.cols
        rows = proposed.rows
      }
      // fire-and-forget: a resize reject is non-fatal (the next fit corrects it); void it so
      // no-floating-promises is satisfied. NEVER the value — just a code on failure.
      void window.terminal
        .resize(terminalId, cols, rows)
        .catch(() => console.warn('[c9watch][term] code=resize_failed'))
    }
    doFitRef.current = doFit

    // WebGL is the ACTIVE renderer; canvas/dom is fallback only (terminal.md). The GPU was off
    // app-wide from 2026-08-03 to 2026-09-22 (an amdgpu shader page fault kept blanking every live
    // terminal — the story is in the GPU block of src/main/index.ts), so this recovery path is
    // not theoretical. On context loss: dispose the addon → xterm falls back to canvas
    // automatically → surface it (don't keep claiming WebGL). A construction failure also falls
    // back. Loaded AFTER doFit is defined so the loss handler can re-fit (see below) —
    // loadAddon order is irrelevant to the addon itself. [.claude/rules/terminal.md]
    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => {
        webgl.dispose()
        // RE-FIT before repainting. The fallback renderer measures its OWN cell size, so the
        // cols/rows computed under WebGL no longer match the box — cols × cellWidth ends up
        // WIDER than the frame. xterm parks its focused helper textarea on the cursor cell (in
        // px), so as you keep typing that focused element walks past the right edge and the
        // browser scrolls the frame to reveal it: the view slides right and never comes back
        // (the frame clips, it has no user scrollbar). Only an unrelated window resize fixed it.
        // doFit() recomputes cols/rows for the LIVE renderer and resizes the PTY first.
        // The frame is also `overflow: clip` now, so it can never be scrolled at all — belt and
        // suspenders, since a wrong cell measurement must not be able to hide the left columns.
        doFit()
        // FORCE a full redraw after the swap. The fallback renderer only paints DIRTY cells,
        // so everything already on screen stays black until something else damages it — the
        // terminal looks dead while the PTY is healthy and the buffer is intact (observed
        // after an amdgpu ring reset killed the GPU process; a window resize was the only
        // way back). clearTextureAtlas() drops the glyph cache the dead context owned;
        // refresh(0, rows-1) repaints every row. [.claude/rules/terminal.md]
        term.clearTextureAtlas()
        term.refresh(0, term.rows - 1)
        console.warn('[c9watch][term] WebGL context lost — fell back to canvas/dom renderer')
      })
      term.loadAddon(webgl)
    } catch (e) {
      console.warn('[c9watch][term] WebGL addon failed, using canvas/dom fallback', e)
    }

    // Keystrokes → the PTY over the port (NOT window.pty). One message per chunk. Keys typed
    // before the port pairs wait in `pendingInput` and go out, in order, the moment it pairs
    // (the operator can click into a new pane and type before main hands the port over). The
    // queue lives in this effect run, so a re-open or a remount starts with an empty one.
    const pendingInput: string[] = []
    const sendInput = (data: string): void => {
      const port = portRef.current
      if (port === null) {
        pendingInput.push(data)
        return
      }
      const msg: TerminalPortRendererMessage = { type: 'input', data }
      port.postMessage(msg)
    }
    const dataDisposable = term.onData(sendInput)

    // Story 5.1 fix — receive the real MessagePort via the main-world-port pattern.
    // `contextBridge` CANNOT marshal a live port as a callback arg (stripped of methods).
    // The preload forwards it via `window.postMessage(TERMINAL_PORT_TAG, '*', [port])`;
    // we pair it here via a `window` `'message'` listener keyed on the tag + terminalId + openToken.
    // The listener is one-shot: once it pairs its port it removes itself (a terminal receives
    // exactly one port per open; a re-open bumps openNonce and re-runs this effect with a
    // fresh listener + a fresh openToken). Match on terminalId so kept-alive terminals can't
    // cross-wire, AND on openToken (Story 5.4) so a re-open of the SAME terminalId (a StrictMode
    // dev double-mount, or a dead-pane re-open) pairs only THIS open's port — never the stale, already-closed
    // port from the prior open (which would leave the terminal blank).
    const portHandler = (
      e: MessageEvent<{ tag: string; terminalId: string; openToken: string }>
    ): void => {
      if (
        e.data?.tag !== TERMINAL_PORT_TAG ||
        e.data?.terminalId !== terminalId ||
        e.data?.openToken !== openToken
      )
        return
      const port = e.ports[0]
      if (!port) return
      // One-shot: remove the listener immediately after pairing (no re-fire risk).
      window.removeEventListener('message', portHandler)
      portRef.current = port
      port.onmessage = (event: MessageEvent<TerminalPortMainMessage>): void => {
        const m = event.data
        if (m.type === 'output') {
          // xterm.write(data, callback): the callback fires when the chunk is rendered → ACK
          // main so it can drain the backlog (renderer-ACK flow control, AR-4).
          term.write(m.data, () => {
            const ack: TerminalPortRendererMessage = { type: 'ack' }
            port.postMessage(ack)
          })
        } else if (m.type === 'snapshot') {
          // The screen as main's mirror holds it (a reload, a re-attach): replace what xterm shows,
          // then ACK like an output chunk — the snapshot counts toward flow control (spec §3).
          term.reset()
          term.write(m.data, () => {
            const ack: TerminalPortRendererMessage = { type: 'ack' }
            port.postMessage(ack)
          })
        } else {
          // type === 'exit' — the pty exited; the durable dead-terminal push also arrives over
          // CH.terminalExit (onExit below). Either path flips the pane.
          setDead(deadFrom(m.exitCode, m.signal))
        }
      }
      port.start()
      // Send what was typed before the port paired, in typed order.
      for (const data of pendingInput.splice(0)) sendInput(data)
      // First fit AFTER the port is wired so the initial resize reaches a live pty.
      doFit()
      // Only a terminal the operator is looking at takes focus: a kept-alive or API-created one
      // mounting hidden must not pull the keys away from the one in view (R10).
      if (takeFocusRef.current) focusTerminal(term)
    }
    window.addEventListener('message', portHandler)
    // Open the terminal: triggers main to spawn the pty + transfer the MessagePort.
    // The port arrives asynchronously via the window 'message' listener above (tagged with THIS
    // openToken so a re-open of the same terminalId can't deliver us a stale port).
    const unsubscribeOpen = window.terminal.open(terminalId, openToken)

    // The durable dead-terminal signal (CH.terminalExit) — drives the pane even if the port is
    // already gone. PER-TERMINAL local state; the board + siblings are untouched (AC-4).
    const offExit = window.terminal.onExit((info: TerminalExitEvent) => {
      if (info.terminalId === terminalId) setDead(deadFrom(info.exitCode, info.signal))
    })

    // A phone `New session` respawned THIS dead terminal in place (spec §8): re-open into it.
    const offRevive = onRespawnedWhileDead(terminalId, deadRef, () => setOpenNonce((n) => n + 1))

    // Spec 2026-11-25 §4 — who owns the pty's size. The phone: the xterm takes its cols×rows (main
    // already resized the pty, so this is the reflow after it, terminal.md). The desktop again: fit
    // the pane and report, which resizes the pty back.
    const offSizeOwner = window.terminal.onSizeOwner((event) => {
      if (event.terminalId !== terminalId) return
      if (event.owner === 'phone') {
        phoneSizeRef.current = { cols: event.cols, rows: event.rows }
        setPhoneSize(phoneSizeRef.current)
        term.resize(event.cols, event.rows)
      } else {
        phoneSizeRef.current = null
        setPhoneSize(null)
        doFit()
      }
    })

    const ro = new ResizeObserver(() => doFit())
    ro.observe(container)

    // ── Terminal clipboard feature ────────────────────────────────────────────────
    //
    // (1) Ctrl+V takeover — forward `\x16` to the PTY, suppress xterm's text-paste.
    //
    // Problem: xterm intercepts Ctrl+V via a DOM `paste` event on its internal textarea
    // and sends the clipboard TEXT to the PTY — so `claude`'s own `Ctrl+V` image-paste
    // never fires (the `0x16` byte never reaches claude's stdin).
    //
    // Fix: attachCustomKeyEventHandler captures Ctrl+V keydown and manually sends `\x16`
    // through sendInput (the onData path), then returns `false` (xterm does nothing further).
    // A capture-phase `paste` listener on the container also calls stopImmediatePropagation()
    // so xterm's paste handler (on the descendant textarea) never fires — ensuring exactly
    // ONE `\x16` per keypress, never a text paste (Konsole parity). [spec §Ctrl+V takeover]
    term.attachCustomKeyEventHandler((event: KeyboardEvent): boolean => {
      if (
        event.type === 'keydown' &&
        event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key.toLowerCase() === 'v'
      ) {
        // Forward the raw control byte through the same sendInput the onData handler uses
        // (queued until the port pairs).
        sendInput('\x16')
        return false // suppress xterm: no key-sequence write, no built-in paste
      }

      // ── Shortcut expander — the ONE chord that opens the box ────────────────────────
      //
      // Ctrl+Alt+<A-Z> IS encodable by a pty, so every chord that is not the expander's must
      // fall through completely untouched (no preventDefault, no stopPropagation) and let xterm
      // emit its ESC + control byte. Only the expander chord is swallowed, and only on a live
      // pane. The expanded text is TYPED by the box's onExpand, never submitted (S-1).
      const chord = chordFromEvent(event)
      if (chord !== null && chord === expanderChordRef.current && deadRef.current === null) {
        setExpanderOpen(true)
        event.preventDefault()
        // Belt-and-braces with App.tsx's `!e.altKey` guard — correctness must not depend on
        // listener ordering.
        event.stopPropagation()
        return false
      }
      return true // all other keys pass through to xterm unchanged
    })

    // Capture-phase paste suppressor — catches the browser `paste` event BEFORE xterm's
    // textarea listener fires. Prevents clipboard text from being sent to the PTY via the
    // paste path. Combined with the custom key handler above, Ctrl+V sends exactly one
    // `\x16` and NEVER a text paste. Disposed in cleanup below.
    const pasteHandler = (e: Event): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    container.addEventListener('paste', pasteHandler, true) // capture phase

    // (2) Right-click context menu — Copy / Paste entries.
    //
    // Opens a renderer-drawn menu at the cursor position; the menu component handles dismiss.
    // `canCopy` is set at right-click time from `term.hasSelection()`. `canPaste` is initially
    // false and updated async after `clipboard.readText()` resolves (menu shows immediately,
    // Paste entry lights up a moment later if the clipboard has text).
    // [spec §Context menu; .claude/rules/ipc.md; .claude/rules/zod-boundaries.md]
    const contextMenuHandler = (e: MouseEvent): void => {
      e.preventDefault()
      // Settings → Terminal picks the click; read at click time so a change never re-creates
      // the terminal. A plain right-click under a Shift trigger is claude's (it pastes).
      if (!opensTerminalMenu(settingsStore.getState().terminalMenuTrigger, e)) return
      const t = termRef.current
      const canCopy = t ? t.hasSelection() : false
      setMenu({ x: e.clientX, y: e.clientY, canCopy, canPaste: false })
      // Read the clipboard text async to decide if Paste should be enabled.
      // void-wrapped (no-floating-promises). NEVER log the text value (user content).
      void window.clipboard
        .readText()
        .then((text) => {
          setMenu((prev) => (prev !== null ? { ...prev, canPaste: text.length > 0 } : prev))
        })
        .catch(() => {
          // Paste stays disabled; no log needed (clipboard read failure is non-fatal).
        })
    }
    container.addEventListener('contextmenu', contextMenuHandler)

    return () => {
      // Clipboard feature cleanup — remove listeners BEFORE disposing the terminal.
      container.removeEventListener('contextmenu', contextMenuHandler)
      container.removeEventListener('paste', pasteHandler, true)
      container.removeEventListener('mousedown', linkGuard.onMouseDown, true)
      container.removeEventListener('mouseup', linkGuard.onMouseUp, true)
      container.removeEventListener('mousedown', pathGuard.onMouseDown, true)
      container.removeEventListener('mouseup', pathGuard.onMouseUp, true)
      // Dismiss any open context menu when this effect re-runs (a re-open) or unmounts.
      setMenu(null)

      ro.disconnect()
      dataDisposable.dispose()
      // Clean up the message listener if the port was never delivered (e.g. manager not ready
      // → dead-pane push via CH.terminalExit; the portHandler never fired). If it already fired
      // it removed itself (one-shot), so this is a safe no-op in the happy path.
      window.removeEventListener('message', portHandler)
      unsubscribeOpen()
      offExit()
      offRevive()
      offSizeOwner()
      doFitRef.current = null
      // Stop the pty cleanly (port.close() THEN pty.kill() in main) — no orphan from a normal
      // close. fire-and-forget: a stop reject is non-fatal on teardown.
      // Story 5.6 — pass THIS effect's openToken so main can identify a stale StrictMode
      // cleanup-stop (where open(tok2) has already updated the stored token to tok2, making
      // this stop(tok1) stale → no-op). The PTY stays alive, wired to mount2's port.
      void window.terminal
        .stop(terminalId, openToken)
        .catch(() => console.warn('[c9watch][term] code=stop_failed'))
      const port = portRef.current
      if (port) {
        port.onmessage = null
        try {
          port.close()
        } catch {
          /* port may already be closed */
        }
        portRef.current = null
      }
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
    // terminalId + openNonce are the ONLY recreate keys (the dead-pane fallback re-open bumps
    // openNonce). fontSize is applied live in the second effect, never here — so it is
    // intentionally not a dependency.
  }, [terminalId, openNonce])

  // --- Apply a LIVE font-size change WITHOUT recreating the terminal (F3/F5). ---------------
  // A settings change sets term.options.fontSize then re-fits (which re-sends dims to main).
  useEffect(() => {
    // Keep the ref current so a later create (a re-open) starts at the live size.
    fontSizeRef.current = fontSize
    const term = termRef.current
    const fit = fitRef.current
    if (!term || !fit) return
    term.options.fontSize = fontSize
    doFitRef.current?.()
  }, [fontSize, terminalId])

  // --- Apply a LIVE theme change WITHOUT recreating the terminal (custom themes). ------------
  useEffect(() => {
    themeTerminalRef.current = themeTerminal
    terminalSchemeRef.current = terminalScheme
    themeColorSchemeRef.current = themeColorScheme
    const term = termRef.current
    if (!term) return
    const kind = terminalKindFor(terminalScheme, themeColorScheme)
    // `allowTransparency` follows the theme live, not only at creation: the WebGL atlas draws
    // glyphs on a see-through tile when it is on, and those strokes come out thinner. A terminal
    // born under Liquid Glass kept that thin text after a switch to Paper (operator, 2026-10-02).
    // Set it BEFORE the theme, which reads it for the ground.
    const transparent = themeTerminal.allowTransparency === true
    if (term.options.allowTransparency !== transparent) term.options.allowTransparency = transparent
    term.options.theme = xtermThemeFor(themeTerminal, terminalScheme, { transparent })
    term.options.minimumContrastRatio = minimumContrastFor(kind)
    // The font follows the kind too; a new face can change the cell width, so re-fit (the
    // font-size effect's path: non-zero box first, then send the dims to main).
    const font = terminalFontFor(kind)
    if (term.options.fontFamily === font.fontFamily && term.options.fontWeight === font.fontWeight)
      return
    term.options.fontFamily = font.fontFamily
    term.options.fontWeight = font.fontWeight
    doFitRef.current?.()
  }, [themeTerminal, terminalScheme, themeColorScheme, terminalId])

  // --- Keep the expander chord current for the key handler WITHOUT touching the terminal. ---
  useEffect(() => {
    expanderChordRef.current = expanderChord(expanderKey)
  }, [expanderKey])

  // --- The key handler reads `dead` through a ref (it must not close over state). ----------
  useEffect(() => {
    deadRef.current = dead
  }, [dead])

  // --- R10: take focus whenever this terminal becomes the one in view. ---------------------
  // Declared AFTER the create effect, so on a first mount the terminal already exists. A switch
  // (rail row, board card, notification) flips `takeFocus` → focus lands in xterm, where every
  // key is claude's. The effect re-runs on a re-open too (openNonce), for the fresh instance.
  useEffect(() => {
    takeFocusRef.current = takeFocus
    const term = termRef.current
    if (!takeFocus || term === null) return
    focusTerminal(term)
  }, [takeFocus, openNonce])

  // ── Card shell pane — the divider position ──────────────────────────────────────────────
  // The saved ratio is settings (ONE value for every card); a drag shows live through local state
  // and saves ONCE on release. `persistSettingsPatch` applies optimistically and rolls back a
  // refused write; the refusal is a toast (no dialog holds it — design.md Feedback rule 3).
  const savedRatio = useSettings(selectShellPaneRatio)
  const [dragRatio, setDragRatio] = useState<number | null>(null)
  const shellRatio = dragRatio ?? savedRatio
  const frameRef = useRef<HTMLDivElement | null>(null)
  const shellBounds = useCallback((): { top: number; height: number } | null => {
    const frame = frameRef.current
    if (frame === null) return null
    const rect = frame.getBoundingClientRect()
    const cs = getComputedStyle(frame)
    const padTop = parseFloat(cs.paddingTop) || 0
    const padBottom = parseFloat(cs.paddingBottom) || 0
    const height = rect.height - padTop - padBottom
    return height > 0 ? { top: rect.top + padTop, height } : null
  }, [])
  const commitShellRatio = useCallback(
    (ratio: number): void => {
      setDragRatio(null)
      const next = clampShellRatio(ratio, shellBounds()?.height ?? 0)
      if (next === settingsStore.getState().shellPaneRatio) return
      persistSettingsPatch({ shellPaneRatio: next }).catch(() => {
        console.warn('[claude-watcher][shell] code=shell_ratio_save_failed')
        toast.error('Could not save the divider position.')
      })
    },
    [shellBounds]
  )

  // Re-open fallback: bump the nonce → the mount effect re-runs into the SAME pane (fresh pty +
  // port). Only reachable from the dead pane's button when NO onNewSession prop was provided
  // (the plain-shell terminals view — it has no App-level template/Manage seams to offer).
  const reopen = (): void => {
    setDead(null)
    setOpenNonce((n) => n + 1)
  }

  // UX-10 — Resume from the dead pane. One press at a time; a refusal is mapped copy on the
  // pane's own line (never the thrown message). On success the caller drops this pane.
  const [resuming, setResuming] = useState(false)
  const [resumeError, setResumeError] = useState<string | null>(null)
  const resume = (): void => {
    if (onResume === undefined || resuming) return
    setResuming(true)
    setResumeError(null)
    onResume(terminalId)
      .catch((err: unknown) => {
        console.warn('[claude-watcher][terminal] code=resume_failed')
        setResumeError(resumeErrorCopy(err))
      })
      .finally(() => setResuming(false))
  }

  // ── Terminal clipboard feature — context menu action handlers ─────────────
  //
  // These use `termRef.current` (a ref, not state) so they stay stable across renders
  // and can safely be called asynchronously without stale-closure concerns. All Promise
  // calls are void-wrapped (no-floating-promises). NEVER log the clipboard text value
  // (user content; Guardrail #6; .claude/rules/zod-boundaries.md).

  /** Copy: write `term.getSelection()` to the OS clipboard (guard empty selection). */
  const handleCopy = (): void => {
    const t = termRef.current
    const sel = t?.getSelection() ?? ''
    setMenu(null)
    if (!sel) return
    // Action feedback (spec 2026-09-29 §2.3): the menu has closed, so the result is a toast.
    void window.clipboard.writeText(sel).then(
      () => toast.success('Copied'),
      () => {
        console.warn('[c9watch][clipboard] code=clipboard_write_failed')
        toast.error('Could not copy.')
      }
    )
  }

  /** Paste: read OS clipboard text → `term.paste(text)` if non-empty (bracketed paste). */
  const handlePaste = (): void => {
    const t = termRef.current
    setMenu(null)
    if (!t) return
    void window.clipboard
      .readText()
      .then((text) => {
        if (text) t.paste(text)
      })
      .catch(() => console.warn('[c9watch][clipboard] code=clipboard_paste_failed'))
  }

  /**
   * Dismiss the context menu (called by TerminalContextMenu on outside-click/Esc/scroll/blur).
   * Wrapped in useCallback so its identity is stable across renders — TerminalContextMenu puts
   * it in the dismiss-listener effect's dep array to avoid listener churn per render.
   */
  const handleMenuDismiss = useCallback((): void => {
    setMenu(null)
  }, []) // setMenu is guaranteed stable by React

  // ── Shortcut expander — the box's two exits ─────────────────────────────────────────
  /** Success: write the expanded text over the SAME {type:'input'} frame every keystroke uses
   *  (no new byte path, no \r), close, and give focus back to the terminal.
   *  A MULTI-LINE phrase goes through `term.paste` instead: xterm wraps it in bracketed-paste
   *  markers (its `\n` become `\r` INSIDE them), so claude reads newlines as text, never Enter.
   *  Without bracketed paste on, those `\r` would submit — refuse, write nothing (type, never
   *  submit). The paste still reaches the port through the onData handler. */
  const handleExpand = useCallback((value: string): { code: 'multiline_unsupported' } | null => {
    const term = termRef.current
    if (value.includes('\n')) {
      if (term === null || !term.modes.bracketedPasteMode) return { code: 'multiline_unsupported' }
      term.paste(value)
    } else {
      const p = portRef.current
      if (p) {
        const msg: TerminalPortRendererMessage = { type: 'input', data: value }
        p.postMessage(msg)
      }
    }
    setExpanderOpen(false)
    term?.focus()
    return null
  }, [])

  const handleExpanderClose = useCallback((): void => {
    setExpanderOpen(false)
    termRef.current?.focus()
  }, [])

  // A built-in palette paints the frame's ground too, so a dark terminal inside a light theme has
  // no light rim; under "theme" the token rules (a see-through theme stays see-through).
  const frameBackground = frameBackgroundFor(terminalScheme)
  const frameStyle =
    frameBackground === undefined
      ? undefined
      : ({ '--bg-terminal': frameBackground } as CSSProperties)

  return (
    <div
      ref={frameRef}
      className={`${styles.frame} ${active ? '' : styles.hidden} ${shell !== undefined ? styles.split : ''}`}
      data-testid="embedded-terminal"
      data-terminal-panel={shell === undefined ? '' : undefined}
      data-terminal-id={terminalId}
      data-size-owner={phoneSize !== null ? 'phone' : 'desktop'}
      style={frameStyle}
    >
      {/* Kept-alive hidden uses visibility:hidden on the WHOLE frame (the .hidden class), NEVER
          display:none. It MUST be the frame, not just the inner host: the frame paints an OPAQUE
          bg-terminal background, and all kept-alive frames are stacked (position:absolute, same
          z-index) in .terminalWrap — so hiding only the host left an inactive frame's opaque
          background painting OVER the active terminal whenever it sorted later in DOM order,
          blanking the visible terminal while a 2nd terminal was alive. visibility:hidden keeps the
          layout box, so the inner host stays sized for fit(). */}
      {/* Card shell pane (deviation 9) — claude's half: the xterm host, the expander and the dead
          overlay. `.dead` is inset:0 on THIS box, so a claude exit never covers an open shell. */}
      <div
        className={styles.main}
        data-testid="terminal-main"
        data-terminal-panel={shell !== undefined ? '' : undefined}
      >
        {/* Spec 2026-11-25 §4 — the phone holds the pty's size: the line above its narrow view. The
            xterm itself is sized in the create effect (refs); this is view-state only. */}
        {phoneSize !== null && (
          <div className={styles.phoneNote} data-testid="sized-for-phone">
            {REMOTE_TERMS.sizedForPhone}
          </div>
        )}
        <div
          ref={containerRef}
          className={styles.host}
          data-sized-for-phone={phoneSize !== null ? '' : undefined}
        />
        {/* Shortcut expander — the box over the terminal. Per-terminal view-state; the terminal
            itself is untouched by its open/close (refs). `shortcuts` is already scoped to Global +
            the active workspace by makeSelectVisibleShortcuts. */}
        {expanderOpen && (
          <ExpanderBox
            shortcuts={shortcuts}
            onExpand={handleExpand}
            onClose={handleExpanderClose}
          />
        )}
        {/* Story 6.1 — the dead pane: why it stopped (UX-10 — the exit code or signal, never pty
            content), then New session; plus Resume when the caller can resume (UX-10). */}
        {dead !== null && (
          <div className={styles.dead} role="alert" data-testid="dead-terminal">
            <span className={styles.deadMessage} data-testid="dead-terminal-reason">
              {exitReasonCopy(
                variant === 'shell'
                  ? SHELL_TERMS.label
                  : onNewSession !== undefined
                    ? 'Claude'
                    : 'Terminal',
                dead
              )}
            </span>
            <div className={styles.deadActions}>
              {variant === 'shell' ? (
                // Card shell pane — ONE action: a fresh `$SHELL` in the same folder, into THIS pane
                // (the openNonce re-open). Never Resume, never + New session: a shell is not a session.
                <Button variant="secondary" testId="dead-restart-shell" onClick={reopen}>
                  Restart shell
                </Button>
              ) : (
                <>
                  {onResume !== undefined && (
                    // Resume REPLACES this pane (the caller drops it on success). Secondary: the
                    // `+ New session` beside it stays the surface's one primary.
                    <Button
                      variant="secondary"
                      testId="dead-resume"
                      disabled={resuming}
                      onClick={resume}
                    >
                      Resume conversation
                    </Button>
                  )}
                  {onNewSession !== undefined ? (
                    // Session-templates parity — the dead pane shows the SAME `+ New session` popover
                    // button as the header and the empty board (ONE component, ONE behaviour; the
                    // variant differs only in placement). Its menu is PORTALED to document.body
                    // because this frame is `overflow: clip` and `.dead` opens a stacking context at
                    // z-index 12 — an in-frame popover would be cut at the frame edge with no
                    // scrollbar to recover it (the TerminalContextMenu precedent).
                    //
                    // `key` on `active`: that portal lives OUTSIDE this frame, so it would survive the
                    // frame going `visibility:hidden` on a terminal switch and float over the newly
                    // focused terminal. Re-keying on `active` remounts the button, resetting `open`.
                    <NewSessionButton
                      key={active ? 'ns-active' : 'ns-inactive'}
                      variant="dead"
                      testId="dead-new-session"
                      onPickFolder={onNewSession}
                      onPickTemplate={(t) => onPickTemplate?.(t)}
                      onManage={() => onManageTemplates?.()}
                    />
                  ) : (
                    // Plain-shell terminals view (`#terminals`): no App seams exist, so the ONE action
                    // stays a re-open of a fresh pty into this same pane. `md` — it fills the slot the
                    // 32px `+ New session` primary fills above, so the pane is the same shape either way.
                    <Button variant="secondary" testId="dead-new-session" onClick={reopen}>
                      New session
                    </Button>
                  )}
                </>
              )}
            </div>
            {resumeError !== null && (
              <Callout
                tone="danger"
                title={resumeError}
                announce={false}
                testId="dead-resume-error"
              />
            )}
          </div>
        )}
      </div>
      {shell !== undefined && shell.visible && (
        <ShellDivider
          ratio={shellRatio}
          getBounds={shellBounds}
          onDrag={setDragRatio}
          onCommit={commitShellRatio}
          ariaLabel={SHELL_TERMS.resize}
          testId="shell-divider"
        />
      )}
      {shell !== undefined && (
        // The companion, INSIDE this frame so a kept-alive hide / workspace switch hides both. A
        // hidden pane leaves the flow (position:absolute) so claude gets the height back, but keeps
        // a sized, off-screen box (terminal.md: never display:none — fit() needs a box).
        <div
          className={`${styles.shellSlot} ${shell.visible ? '' : styles.shellSlotHidden}`}
          style={{ flexBasis: `${shellRatio * 100}%`, height: `${shellRatio * 100}%` }}
          data-testid="shell-pane"
          data-visible={shell.visible}
        >
          <EmbeddedTerminal
            terminalId={shell.terminalId}
            variant="shell"
            active={active && shell.visible}
            takeFocus={shell.takeFocus && !shellDead}
            onDeadChange={setShellDead}
          />
        </div>
      )}
      {/* Terminal clipboard feature — context menu portal (renders into document.body via
          createPortal; position:fixed; z-index 1000 above all kept-alive frames).
          Mounted while `menu !== null`, and for MOTION_EXIT_MS after a pointer dismiss (Presence).
          Siblings' menus are untouched: each EmbeddedTerminal owns its own `menu` state. */}
      <Presence value={menu}>
        {(m) => (
          <TerminalContextMenu
            x={m.x}
            y={m.y}
            canCopy={m.canCopy}
            canPaste={m.canPaste}
            onCopy={handleCopy}
            onPaste={handlePaste}
            onDismiss={handleMenuDismiss}
          />
        )}
      </Presence>
    </div>
  )
}
