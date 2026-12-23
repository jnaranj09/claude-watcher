// Story 3.1 (FR-10) — the MAIN-side terminal manager (AC: #1, #2, #4, #8; AR-4/AR-11), and since
// spec 2026-11-25 §2 the app-wide owner of every pty: a pty lives from `spawn` to its `stop`, with
// zero or more SINKS reading it in between.
//
// Owns the set of LIVE terminals keyed by an opaque per-terminal `terminalId` (NOT the
// session `id` — session↔terminal pairing is Story 3.2; F6). For each terminal it:
//   - spawns ONE pty via the injected `ptyFactory.createPty(): IPtyLike` (no real
//     node-pty on the unit-test path — AR-11), with NO reader: `spawn` needs no window;
//   - writes each pty chunk to a screen MIRROR (`terminalMirror`, a headless xterm), then fans it out
//     to every live sink (`terminalSinks`). A window sink is the window's MessagePort (`PortLike`,
//     the MAIN end `port1`) wired to the pty both ways (pty output → port; port input → pty.write)
//     with its own renderer-ACK flow control (createFlowController). The pty pauses while ANY
//     window sink is over its high-water mark and resumes when none is; a remote sink never pauses
//     it (T-P7);
//   - `attach` adds a window sink, `attachSink` any sink, and `detach` removes one: none spawns or
//     kills, so a viewer (a mount, a reload, a second screen) comes and goes while the pty lives
//     on. A sink added to a terminal that has printed gets the mirror's SNAPSHOT first, then every
//     later chunk exactly once (spec §3). `open` is "spawn if not live, then attach a window sink";
//   - on pty exit/die emits a typed dead-terminal signal (onExit) → the per-terminal
//     "Terminal exited." pane (UX-DR18) — one dying pty NEVER takes the board down.
//
// A pty ends ONLY through `stop` (Archive, Delete, a plain shell's pane closing, quit via
// `destroyAll`) or its own exit. On destroy: **every sink's port.close() THEN pty.kill()**
// (architecture.md:554 ordering). The manager NEVER throws across the seam — a spawn/wire failure
// degrades to the dead-terminal signal (never-crash; PRECEDENCE #2). DI seams mirror
// createTrayController / createSettingsStore: inject the pty factory + a code-only `log` sink.
//
// The BYTE TRANSPORT (the MessagePort) is packaged-smoke-only (no `MessagePortMain` in
// jsdom — ipc.md). So the manager talks to a tiny `PortLike` seam, and the `main-unit`
// tests inject a FAKE port + FAKE pty to assert spawn-once / destroy-ordering / dead-pty /
// resize-math / flow-control accounting WITHOUT a real port or pty. The real
// `MessagePortMain` is adapted to `PortLike` in `src/main/ipc/registerTerminalIpc.ts`. [Source:
//  architecture.md:512/:553-559; AR-11; src/main/kde/tray.ts DI-seam precedent]
import * as path from 'path'
import type { IPtyLike, PtyFactory, CreatePtyOptions } from './ptyFactory'
import { createPty as defaultCreatePty } from './ptyFactory'
import type { FlowControlOptions } from './flowControl'
import { createTerminalMirror, MIRROR_SCROLLBACK, type TerminalMirror } from './terminalMirror'
import { createWindowSink, type Sink, type WindowSink } from './terminalSinks'
import type { ScreenRead } from '../send/screenRead'
import type {
  TerminalPortMainMessage,
  TerminalPortRendererMessage
} from '../../shared/ipc/contract'
import { TerminalPortRendererMessageSchema } from '../../shared/schemas/terminal'

/**
 * The minimal MessagePort surface the manager needs (the MAIN end, `port1`). Kept tiny so
 * the test fake implements exactly this — and so NO Electron `MessagePortMain` import sits
 * on the unit-test path. The real `MessagePortMain` is adapted to this in main/ipc/registerTerminalIpc.ts.
 */
export interface PortLike {
  /** Post a typed message to the renderer end. */
  postMessage(message: TerminalPortMainMessage): void
  /** Subscribe to typed messages FROM the renderer end. */
  onMessage(cb: (message: TerminalPortRendererMessage) => void): void
  /** Begin delivering queued messages (Electron MessagePortMain requires an explicit
   *  `start()`; the adapter forwards it). */
  start(): void
  /** Close the port (called BEFORE pty.kill() on destroy — architecture.md:554). */
  close(): void
  /** The renderer end went away (its page reloaded or unmounted without a stop): the manager drops
   *  the sink, so a dead mount can never hold the pty paused. Optional: the unit fakes omit it. */
  onClose?(cb: () => void): void
}

/** The screen a keystroke came from: the desktop window, or the paired phone (spec 2026-11-25 §1).
 *  It labels the metric line `code=permission_answered_key`, nothing else. */
export type InputSource = 'desktop' | 'phone'

/** Who owns a pty's size (spec 2026-11-25 §4): the phone while the remote viewer views this
 *  terminal, the desktop otherwise. */
export type SizeOwner = 'desktop' | 'phone'

/** An owner change (or the phone's size changing under it), with the size the pty now has. */
export interface SizeOwnerEvent {
  terminalId: string
  owner: SizeOwner
  cols: number
  rows: number
}

/** What the remote viewer looks at, and the size of that view. Null: no phone connected. */
export type RemoteView = { terminalId: string | null; cols: number; rows: number } | null

/** What a spawn overrides of `spawnDefaults` (file / args / cwd / env), never the size. */
export type SpawnSpec = Partial<Omit<CreatePtyOptions, 'cols' | 'rows'>>

/** A window sink to attach: the renderer's MessagePort, named by its per-mount `openToken`. */
export interface WindowSinkInput {
  id: string
  port: PortLike
}

export interface TerminalManagerOptions {
  /** The PTY factory DI seam (AR-11). Defaults to the real node-pty-backed `createPty`;
   *  tests inject a fake so NO real node-pty spawns. */
  ptyFactory?: PtyFactory
  /** Default spawn options applied to every spawned terminal (file/cwd/env). The caller
   *  (main/index.ts) supplies the sanitized shell + env; cols/rows come per-spawn. */
  spawnDefaults: Omit<CreatePtyOptions, 'cols' | 'rows'>
  /** Flow-control water marks (DI for tests). Defaults live in flowControl.ts. */
  flowControl?: Pick<FlowControlOptions, 'highWater' | 'lowWater'>
  /** Push a dead-terminal signal toward the renderer (validated-at-source IPC send lives
   *  in the caller). One dying pty → this fires ONCE per terminal; never throws out. */
  onExit: (terminalId: string, exitCode: number, signal?: number) => void
  /**
   * Observe terminal INPUT on its way to the pty, before it is written.
   *
   * Two consumers, both wired in `terminalInputHooks` (ipc/terminalEvents.ts). The key
   * router, mainly for the Escape-interrupt detector: interrupting a claude turn fires
   * no hook and (when interrupted early) leaves no transcript trace, so the keypress the
   * app is already forwarding is the only evidence the session went idle (it reads
   * permission-prompt answers too). And the operator-input recorder, which notes when the
   * operator last typed. `writeSend` bypasses this observer. Purely an
   * observer — it cannot alter or block the write, and a throw from it is swallowed so a
   * consumer fault can never break typing. NEVER log `data` (it is what the operator is
   * typing). [pty/interruptKey.ts] `source` is the screen the key came from (a window sink:
   * `desktop`); it only labels the metric line `code=permission_answered_key`.
   */
  onInput?: (terminalId: string, data: string, source: InputSource) => void
  /** A terminal is gone, by any path (its pty exited, `stop`, `destroyAll`). Fires once per spawn;
   *  a throw from it is logged by code. */
  onEnded?: (terminalId: string) => void
  /** The phone's current view (the hub's remote viewer), read at call time. The size owner is
   *  derived from it (spec §4). Absent: the desktop always owns. */
  remoteView?: () => RemoteView
  /** An owner change was applied to the pty: push it to the window (validated at the caller). */
  onSizeOwner?: (event: SizeOwnerEvent) => void
  /** Log sink — a `code=` ONLY, NEVER a pty/session value (Guardrail #6). Defaults to
   *  console.warn. */
  log?: (message: string) => void
}

/** One live terminal's main-side state. Internal. */
interface LiveTerminal {
  pty: IPtyLike
  /** The screen of the pty (spec §3): every chunk is written here before any sink sees it. */
  mirror: TerminalMirror
  /** The size the desktop last reported (`resize`), or the spawn size: the pty returns to it when
   *  the phone lets go. */
  desktopSize: { cols: number; rows: number }
  /** Who owns the pty's size now, and the size the pty (and the mirror) has. */
  owner: SizeOwner
  ptySize: { cols: number; rows: number }
  /** Whether the pty has printed anything. A terminal that has not has no screen to snapshot. */
  printed: boolean
  /** Every reader of the pty, by sink id. Empty is fine: the pty lives on with nobody looking. */
  sinks: Map<string, Sink>
  /** The output chunks a BUFFERING sink has collected since it was registered, by sink id. They are
   *  posted right after its snapshot. */
  pending: Map<string, string[]>
  /** The sinks whose flow control has the pty paused. The pty resumes when this empties. */
  pausedBy: Set<string>
  ptyDataDisposable: { dispose(): void }
  ptyExitDisposable: { dispose(): void }
  /** The id of the MOST RECENT sink attached (its `openToken`). A cleanup-stop carrying an older
   *  token is stale and no-op'd. */
  openToken: string | undefined
  /** Guards double-teardown (exit + explicit stop racing). */
  destroyed: boolean
}

export interface TerminalManager {
  /** Spawn the pty for `terminalId` with NO reader (spec §2). A terminal that is already live is
   *  left alone (nothing re-spawns). `spec` overrides the `spawnDefaults` `file`/`args`/`cwd`/`env`
   *  for THIS spawn only — the FR-11 launch spawns raw `claude` in the picked cwd; omitted fields
   *  keep the Story-3.1 shell spawn. Returns whether the terminal is live afterwards. A spawn
   *  failure degrades to an immediate dead-terminal signal (`onExit(id, 1)`), never throws. */
  spawn(terminalId: string, spec: SpawnSpec, cols: number, rows: number): boolean
  /** Add a window sink to a LIVE terminal: it is wired to the pty both ways, with a fresh flow
   *  controller, and the stored openToken becomes the sink's id. Nothing is replaced or closed — a
   *  second attach adds a second reader. A terminal that has printed sends the sink its screen
   *  snapshot first (spec §3). An unknown terminal closes the port and returns false. */
  attach(terminalId: string, sink: WindowSinkInput): boolean
  /** Add any sink (the phone's remote sink) to a LIVE terminal: registered buffering, then the
   *  snapshot, then every later chunk once. It reads output only: the caller routes its input. An
   *  unknown terminal closes the sink and returns false. */
  attachSink(terminalId: string, sink: Sink): boolean
  /** Type into a LIVE terminal from a caller that has no port of its own (the phone's `input`
   *  frame, and the Esc of the phone's Stop): the same input path a window's keystrokes take, so
   *  the observer (`onInput`) sees it labelled with `source`. False for an unknown terminal
   *  (nothing is written). NEVER log `data`. */
  input(terminalId: string, data: string, source: InputSource): boolean
  /** The guarded send's writer: `data` goes to the pty WITHOUT the `onInput` observer, so its Enter
   *  is never read as an approval or interrupt key, nor as an operator write. False for an unknown
   *  or ended terminal, or a write that failed. NEVER log `data`. */
  writeSend(terminalId: string, data: string): boolean
  /** The screen read of the guarded send and the phone's Stop: once the terminal's mirror has
   *  parsed every chunk written before this call, `cb(mirror.readScreen())`. `cb(null)` for an
   *  unknown or ended terminal (a mirror disposed while it waited answers null too). The caller
   *  decides and writes inside `cb`, with no await between the read and the write. */
  readScreen(terminalId: string, cb: (screen: ScreenRead | null) => void): void
  /** Give every remote sink of the terminal whose socket has drained below the low mark a fresh
   *  snapshot (`code=remote_sink_resync`). The remote server calls it while a sink is stalled: a
   *  quiet pty sends no chunk to notice the drain. No-op for an unknown terminal. */
  pollSinks(terminalId: string): void
  /** Remove one sink: its port closes, its flow state goes, and a pty it held paused resumes.
   *  NEVER kills the pty. Unknown terminal or sink: no-op. */
  detach(terminalId: string, sinkId: string): void
  /** Spawn if not live, then attach a window sink (`sink.id` = `openToken`, minted when absent).
   *  The pty is spawned once; every later open of a live id only adds a reader.
   *
   *  `spawnOverride` (Story 3.2) overrides the `spawnDefaults` `file`/`args`/`cwd`/`env` for THIS
   *  spawn only. A spawn failure closes the port and degrades to the dead-terminal signal. */
  open(
    terminalId: string,
    port: PortLike,
    cols: number,
    rows: number,
    spawnOverride?: SpawnSpec,
    openToken?: string
  ): void
  /** The DESKTOP's size for the terminal (`CH.terminalResize`): always remembered, and the pty and
   *  mirror are resized (main resizes FIRST — terminal.md) only while the desktop owns the size.
   *  No-op for an unknown or destroyed terminal. */
  resize(terminalId: string, cols: number, rows: number): void
  /** Re-derive every terminal's size owner from `remoteView` (call it when the phone's view
   *  changes). An owner change, or the phone's size changing, resizes the pty and the mirror and
   *  fires `onSizeOwner`; nothing changed fires nothing. */
  refreshSizeOwners(): void
  /** The terminal's current owner and pty size, or null for an unknown terminal. */
  sizeOwnerOf(terminalId: string): SizeOwnerEvent | null
  /** Destroy the terminal: every sink's port.close() THEN pty.kill() (architecture.md:554).
   *  Idempotent; never throws.
   *
   *  Token-aware stop (Story 5.6): when `openToken` is PROVIDED and does NOT match the
   *  terminal's current stored token, the stop is STALE (a superseded mount's cleanup-stop)
   *  and is a NO-OP. When `openToken` is omitted (user/force stop) OR matches, the terminal
   *  is killed unconditionally. */
  stop(terminalId: string, openToken?: string): void
  /** Whether a terminal id is currently live (for tests/diagnostics). */
  has(terminalId: string): boolean
  /** How many sinks read a live terminal (0 for an unknown one). For tests/diagnostics. */
  sinkCount(terminalId: string): number
  /** The PTY shell/pane-leader pid for a live terminal, or null if unknown/destroyed. The
   *  launch correlation reads this as the ancestor of the launched `claude` session
   *  (`isAncestorOf(leaderPid, …)`). It is the SHELL leader, NOT claude (claude is a
   *  descendant) and NEVER an identity key — a wandering thread id; terminals key by
   *  `terminalId` (F6). [Source: story 3.2 Task 2; oq-6 finding §E3 (shell→claude descendant)] */
  pidOf(terminalId: string): number | null
  /** Tear down ALL terminals (on quit). Idempotent; never throws. */
  destroyAll(): void
}

/**
 * Build the terminal manager (AC-1/2/4/8). All external touches (pty factory, port) are
 * injected/seamed; every step that could throw is wrapped so one terminal's failure never
 * escapes (never-crash). The flow-control accounting is the pure `createFlowController`.
 */
export function createTerminalManager(options: TerminalManagerOptions): TerminalManager {
  /**
   * Apply one validated renderer→pty port message — ONE implementation for every sink, so a sink
   * attached later can never drift from the first (the input observer once existed on the spawn
   * port only and never fired for a re-mounted renderer).
   *
   * The observer runs BEFORE the write and can neither alter nor block it; a throw from it
   * is swallowed so a consumer fault can never break typing. NEVER log `data`. `source` is the
   * screen the port belongs to (spec 2026-11-25 §1); a window sink's is `desktop`.
   */
  function applyPortInput(
    terminalId: string,
    term: IPtyLike,
    flow: { onAck: () => void },
    valid: { type: 'input'; data: string } | { type: 'ack' },
    source: InputSource = 'desktop'
  ): void {
    if (valid.type !== 'input') {
      flow.onAck() // the renderer rendered one output chunk; drain the backlog
      return
    }
    try {
      options.onInput?.(terminalId, valid.data, source)
    } catch {
      /* an observer must never break typing */
    }
    try {
      term.write(valid.data)
    } catch {
      log('[c9watch][term] code=pty_write_failed')
    }
  }

  const ptyFactory = options.ptyFactory ?? defaultCreatePty
  const log = options.log ?? ((message: string): void => console.warn(message))
  const terminals = new Map<string, LiveTerminal>()
  let sinkSeq = 0

  /** Close a sink or a port; a failure logs a code and never stops the caller. */
  function closeSink(sink: { close(): void }): void {
    try {
      sink.close()
    } catch {
      log('[c9watch][term] code=port_close_failed')
    }
  }

  /** Internal teardown shared by stop() and a pty-exit. Ordering: every port.close() THEN
   *  pty.kill() (architecture.md:554). Idempotent + never throws. Does NOT itself fire
   *  onExit — the caller decides whether this is a death (fire) or an explicit stop (silent). */
  function teardown(terminalId: string, live: LiveTerminal): void {
    if (live.destroyed) return
    live.destroyed = true
    terminals.delete(terminalId)
    // Dispose the pty listeners first so a late exit during teardown can't re-enter.
    try {
      live.ptyDataDisposable.dispose()
    } catch {
      /* disposing a listener must never throw out */
    }
    try {
      live.ptyExitDisposable.dispose()
    } catch {
      /* disposing a listener must never throw out of a kill */
    }
    // port.close() BEFORE pty.kill() (architecture.md:554).
    for (const sink of live.sinks.values()) closeSink(sink)
    live.sinks.clear()
    live.pending.clear()
    live.pausedBy.clear()
    live.mirror.dispose()
    try {
      live.pty.kill()
    } catch {
      log('[c9watch][term] code=pty_kill_failed')
    }
    try {
      options.onEnded?.(terminalId)
    } catch {
      log('[claude-watcher][term] code=ended_observer_failed')
    }
  }

  function spawn(terminalId: string, spec: SpawnSpec, cols: number, rows: number): boolean {
    if (terminals.has(terminalId)) return true // live already: never a second pty
    let term: IPtyLike
    try {
      // Story 3.2 — the launch passes a spec (file='claude', cwd=<picked>); without it this is the
      // Story-3.1 shell spawn (spawnDefaults), unchanged.
      // The cwd is normalized HERE, the one spawn call: node-pty copies it into env.PWD and bash
      // keeps an inherited PWD that names the same folder — slash included — so a stored
      // `…/proj/` printed an empty `\W` in the operator's prompt (2026-10-05).
      const merged = { ...options.spawnDefaults, ...spec }
      term = ptyFactory({
        ...merged,
        ...(merged.cwd !== undefined ? { cwd: path.resolve(merged.cwd) } : {}),
        cols,
        rows
      })
    } catch {
      // A spawn failure degrades to an immediate dead-terminal signal — NEVER throws across
      // the seam (never-crash; the renderer shows the dead pane). Log a code only.
      log('[c9watch][term] code=pty_spawn_failed')
      options.onExit(terminalId, 1)
      return false
    }

    const mirror = createTerminalMirror(cols, rows, MIRROR_SCROLLBACK, log)

    // pty output → the mirror, then every sink (a window sink accounts one unacked chunk). Re-check destroyed so a
    // late chunk during teardown is a no-op.
    const ptyDataDisposable = term.onData((data) => {
      const liveNow = terminals.get(terminalId)
      if (!liveNow || liveNow.destroyed) return
      // The mirror first, then the sinks (spec §3): a snapshot taken later holds this chunk, and a
      // sink buffering since before it gets the chunk after its snapshot.
      liveNow.mirror.write(data)
      liveNow.printed = true
      for (const sink of [...liveNow.sinks.values()]) deliverOutput(liveNow, sink, data)
    })

    // pty exit/die → dead-terminal signal (UX-DR18). Tear down (every port.close() THEN already-
    // dead pty.kill() is a harmless no-op) and fire onExit ONCE. One dying pty never takes
    // the board/window down (PRECEDENCE #2). Also push the exit in-band over each port so the
    // renderer sees it while draining the byte stream.
    const ptyExitDisposable = term.onExit(({ exitCode, signal }) => {
      const liveNow = terminals.get(terminalId)
      // UX-10 — a signal (≥ 1) rides along so the dead pane can name it; 0/none is a plain exit.
      const signaled = signal !== undefined && signal > 0
      if (liveNow) {
        for (const sink of liveNow.sinks.values()) {
          try {
            sink.post(signaled ? { type: 'exit', exitCode, signal } : { type: 'exit', exitCode })
          } catch {
            /* the port may already be gone; the IPC onExit below is the durable signal */
          }
        }
        teardown(terminalId, liveNow)
      }
      if (signaled) options.onExit(terminalId, exitCode, signal)
      else options.onExit(terminalId, exitCode)
    })

    terminals.set(terminalId, {
      pty: term,
      mirror,
      desktopSize: { cols, rows },
      owner: 'desktop',
      ptySize: { cols, rows },
      printed: false,
      sinks: new Map(),
      pending: new Map(),
      pausedBy: new Set(),
      ptyDataDisposable,
      ptyExitDisposable,
      openToken: undefined,
      destroyed: false
    })
    // The phone may already view this terminal (spec §4): it owns the size from the first byte.
    const born = terminals.get(terminalId)
    if (born !== undefined && settleSizeOwner(terminalId, born)) pushSizeOwner(terminalId, born)
    return true
  }

  /** One message to one sink; a transport that throws is logged by code and skipped. */
  function postTo(sink: Sink, message: TerminalPortMainMessage): void {
    try {
      sink.post(message)
    } catch {
      log('[c9watch][term] code=port_post_failed')
    }
  }

  /** One output chunk to one sink: collected while the sink waits for its snapshot, posted when it
   *  is live. A live remote sink whose socket has drained gets a fresh snapshot (it dropped chunks
   *  while it was stalled, and the mirror already holds this one). */
  function deliverOutput(live: LiveTerminal, sink: Sink, data: string): void {
    if (sink.state === 'buffering') {
      live.pending.get(sink.id)?.push(data)
      return
    }
    postTo(sink, { type: 'output', data })
    resyncIfDue(live, sink)
  }

  /** A live sink whose socket has drained below the low mark gets a fresh snapshot. */
  function resyncIfDue(live: LiveTerminal, sink: Sink): void {
    if (sink.state !== 'live' || !sink.resyncDue()) return
    log('[claude-watcher][term] code=remote_sink_resync')
    startSnapshot(live, sink)
  }

  /** The snapshot sequence (spec §3). The sink is already registered, so from now on it collects
   *  every chunk. Once the mirror has parsed everything written before this call, the screen is
   *  posted, then the collected chunks, then the sink is live. A terminal that has printed nothing
   *  has no screen: the sink is live at once. */
  function startSnapshot(live: LiveTerminal, sink: Sink): void {
    if (!live.printed) {
      sink.state = 'live'
      return
    }
    sink.state = 'buffering'
    live.pending.set(sink.id, [])
    live.mirror.flush(() => {
      const chunks = live.pending.get(sink.id)
      // The sink left (detach, stop, a re-attach under its id) while the mirror was parsing.
      if (live.destroyed || live.sinks.get(sink.id) !== sink || chunks === undefined) return
      live.pending.delete(sink.id)
      postTo(sink, { type: 'snapshot', data: live.mirror.serialize() })
      for (const data of chunks) postTo(sink, { type: 'output', data })
      sink.state = 'live'
    })
  }

  function detach(terminalId: string, sinkId: string): void {
    const live = terminals.get(terminalId)
    const sink = live?.sinks.get(sinkId)
    if (live === undefined || live.destroyed || sink === undefined) return
    live.sinks.delete(sinkId)
    live.pending.delete(sinkId)
    closeSink(sink)
    // A sink that held the pty paused can no longer ack: the pty resumes once nobody else holds it.
    if (live.pausedBy.delete(sinkId) && live.pausedBy.size === 0) resumePty(live)
  }

  function resumePty(live: LiveTerminal): void {
    try {
      live.pty.resume()
    } catch {
      log('[c9watch][term] code=pty_resume_failed')
    }
  }

  /** A window sink's flow control (renderer-ACK flow control on the OUTPUT path): each chunk sent to
   *  the renderer is a backlog++; each renderer ACK is a backlog--. Crossing the high-water mark
   *  pauses the pty; draining below the low-water mark resumes it (AR-4; architecture.md:557-559).
   *  The pty is paused while ANY window sink is over the mark, and resumes when none is. */
  function sinkFlow(live: LiveTerminal, sinkId: string): FlowControlOptions {
    return {
      ...(options.flowControl?.highWater !== undefined
        ? { highWater: options.flowControl.highWater }
        : {}),
      ...(options.flowControl?.lowWater !== undefined
        ? { lowWater: options.flowControl.lowWater }
        : {}),
      pause: () => {
        live.pausedBy.add(sinkId)
        if (live.pausedBy.size > 1) return // another sink already paused it
        try {
          live.pty.pause()
        } catch {
          log('[c9watch][term] code=pty_pause_failed')
        }
      },
      resume: () => {
        if (live.pausedBy.delete(sinkId) && live.pausedBy.size === 0) resumePty(live)
      }
    }
  }

  /** Wire a sink's port both ways: keystrokes → pty.write, ACK → flow.onAck, and the renderer end
   *  closing → the sink drops. The port is a CROSS-PROCESS boundary (MessagePortMain), so each
   *  message is UNTRUSTED → safeParse and DROP a malformed one (log path/code only — never the
   *  value). This prevents a message with an unknown `type` (or a missing `data` on an `input`)
   *  from silently falling through to the ack branch and draining flow control (code-review M-1;
   *  zod-boundaries.md). The discriminant is asserted here, NOT cast — `message` arrives as the
   *  typed projection but we re-validate the shape at the seam. */
  function wireSinkPort(terminalId: string, live: LiveTerminal, sink: WindowSink): void {
    sink.port.onMessage((message) => {
      if (live.destroyed || live.sinks.get(sink.id) !== sink) return
      const r = TerminalPortRendererMessageSchema.safeParse(message)
      if (!r.success) {
        const issue = r.error.issues[0]
        log(
          `[c9watch][term] dropped port message path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
        )
        return
      }
      applyPortInput(terminalId, live.pty, sink.flow, r.data, 'desktop')
    })
    sink.port.onClose?.(() => {
      if (live.sinks.get(sink.id) === sink) detach(terminalId, sink.id)
    })
  }

  function attach(terminalId: string, input: WindowSinkInput): boolean {
    const live = terminals.get(terminalId)
    if (live === undefined || live.destroyed) {
      closeSink(input.port)
      return false
    }
    // The same id again (a repeat of one mount's open) replaces that one sink, nothing else.
    detach(terminalId, input.id)
    const sink = createWindowSink(input.id, input.port, sinkFlow(live, input.id))
    wireSinkPort(terminalId, live, sink)
    live.sinks.set(sink.id, sink)
    live.openToken = sink.id

    // Begin delivering queued port messages (Electron MessagePortMain needs an explicit start).
    try {
      sink.port.start()
    } catch {
      log('[c9watch][term] code=port_start_failed')
    }
    startSnapshot(live, sink)
    return true
  }

  function attachSink(terminalId: string, sink: Sink): boolean {
    const live = terminals.get(terminalId)
    if (live === undefined || live.destroyed) {
      closeSink(sink)
      return false
    }
    detach(terminalId, sink.id)
    live.sinks.set(sink.id, sink)
    startSnapshot(live, sink)
    return true
  }

  function input(terminalId: string, data: string, source: InputSource): boolean {
    const live = terminals.get(terminalId)
    if (live === undefined || live.destroyed) return false
    applyPortInput(
      terminalId,
      live.pty,
      { onAck: () => undefined },
      { type: 'input', data },
      source
    )
    return true
  }

  function writeSend(terminalId: string, data: string): boolean {
    const live = terminals.get(terminalId)
    if (live === undefined || live.destroyed) return false
    try {
      live.pty.write(data)
      return true
    } catch {
      log('[claude-watcher][term] code=pty_write_failed')
      return false
    }
  }

  function readScreen(terminalId: string, cb: (screen: ScreenRead | null) => void): void {
    const live = terminals.get(terminalId)
    if (live === undefined || live.destroyed) {
      cb(null)
      return
    }
    live.mirror.flush(() => cb(live.mirror.readScreen()))
  }

  function pollSinks(terminalId: string): void {
    const live = terminals.get(terminalId)
    if (live === undefined || live.destroyed) return
    for (const sink of [...live.sinks.values()]) resyncIfDue(live, sink)
  }

  function open(
    terminalId: string,
    port: PortLike,
    cols: number,
    rows: number,
    spawnOverride?: SpawnSpec,
    openToken?: string
  ): void {
    if (!spawn(terminalId, spawnOverride ?? {}, cols, rows)) {
      // The spawn failed (onExit already fired): close the just-transferred port so it doesn't dangle.
      closeSink(port)
      return
    }
    attach(terminalId, { id: openToken ?? `sink-${++sinkSeq}`, port })
  }

  /** Resize the pty and the mirror to the same size, so a snapshot after it is the screen the pty
   *  draws. Never throws out. */
  function applySize(live: LiveTerminal, cols: number, rows: number): void {
    try {
      live.pty.resize(cols, rows)
    } catch {
      log('[c9watch][term] code=pty_resize_failed')
    }
    live.mirror.resize(cols, rows)
    live.ptySize = { cols, rows }
  }

  function resize(terminalId: string, cols: number, rows: number): void {
    const live = terminals.get(terminalId)
    if (!live || live.destroyed) return
    // Guard already enforced by the Zod boundary; belt-and-suspenders here too.
    if (!(cols > 0 && rows > 0)) return
    live.desktopSize = { cols, rows }
    // The phone holds the size: the desktop's is only remembered, for when it comes back (spec §4).
    // Main resizes the pty FIRST (terminal.md resize-ordering).
    if (live.owner === 'desktop') applySize(live, cols, rows)
  }

  function sizeOwnerOf(terminalId: string): SizeOwnerEvent | null {
    const live = terminals.get(terminalId)
    if (!live || live.destroyed) return null
    return { terminalId, owner: live.owner, ...live.ptySize }
  }

  /** The phone's view size when it views `terminalId`, else null. */
  function phoneSize(terminalId: string): { cols: number; rows: number } | null {
    const view = options.remoteView?.() ?? null
    return view !== null && view.terminalId === terminalId && view.cols > 0 && view.rows > 0
      ? { cols: view.cols, rows: view.rows }
      : null
  }

  /** Move one terminal to the owner and size the phone's view calls for. False when nothing
   *  changed. */
  function settleSizeOwner(terminalId: string, live: LiveTerminal): boolean {
    const phone = phoneSize(terminalId)
    const owner: SizeOwner = phone === null ? 'desktop' : 'phone'
    const size = phone ?? live.desktopSize
    const same = live.ptySize.cols === size.cols && live.ptySize.rows === size.rows
    if (live.owner === owner && same) return false
    live.owner = owner
    applySize(live, size.cols, size.rows)
    return true
  }

  /** Tell the window the terminal's owner and size; a throwing sink never breaks the caller. */
  function pushSizeOwner(terminalId: string, live: LiveTerminal): void {
    try {
      options.onSizeOwner?.({ terminalId, owner: live.owner, ...live.ptySize })
    } catch {
      log('[claude-watcher][term] code=size_owner_push_failed')
    }
  }

  function refreshSizeOwners(): void {
    for (const [terminalId, live] of [...terminals.entries()]) {
      if (!live.destroyed && settleSizeOwner(terminalId, live)) pushSizeOwner(terminalId, live)
    }
  }

  function stop(terminalId: string, openToken?: string): void {
    const live = terminals.get(terminalId)
    if (!live) return
    // Story 5.6 — token-aware stop: if openToken is provided AND it does NOT match the
    // terminal's current stored token, this stop is STALE (a superseded mount's cleanup-stop —
    // e.g. the StrictMode transient unmount of mount1, after mount2 attached and updated the
    // stored token to tok2). NO-OP: the PTY must stay alive, wired to mount2's port.
    // If openToken is omitted (user-initiated / force stop, quit teardown) OR matches
    // the stored token → kill unconditionally.
    if (openToken !== undefined && openToken !== live.openToken) return
    // Explicit stop: tear down (every port.close() THEN pty.kill()) and DO NOT fire onExit (the
    // caller initiated this — it doesn't need a dead-terminal push for its own stop).
    teardown(terminalId, live)
  }

  function has(terminalId: string): boolean {
    return terminals.has(terminalId)
  }

  function sinkCount(terminalId: string): number {
    return terminals.get(terminalId)?.sinks.size ?? 0
  }

  function pidOf(terminalId: string): number | null {
    const live = terminals.get(terminalId)
    if (!live || live.destroyed) return null
    // The pty's pid is informational (a wandering thread id; never identity — F6). Reading it
    // never throws; a missing/exotic pty surfaces null rather than crashing the caller.
    try {
      const pid = live.pty.pid
      return Number.isInteger(pid) && pid > 0 ? pid : null
    } catch {
      return null
    }
  }

  function destroyAll(): void {
    // Snapshot the entries — teardown mutates the map.
    for (const [terminalId, live] of [...terminals.entries()]) {
      teardown(terminalId, live)
    }
  }

  return {
    spawn,
    attach,
    attachSink,
    input,
    writeSend,
    readScreen,
    pollSinks,
    detach,
    open,
    resize,
    refreshSizeOwners,
    sizeOwnerOf,
    stop,
    has,
    sinkCount,
    pidOf,
    destroyAll
  }
}
