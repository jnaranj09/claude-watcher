// Story 3.1 (FR-10) — the MAIN-side terminal manager (AC: #1, #2, #4, #8; AR-4/AR-11), and since
// spec 2026-11-25 §2 the app-wide owner of every pty: a pty lives from `spawn` to its `stop`, with
// zero or more SINKS reading it in between.
//
// Owns the set of LIVE terminals keyed by an opaque per-terminal `terminalId` (NOT the
// session `id` — session↔terminal pairing is Story 3.2; F6). For each terminal it:
//   - spawns ONE pty via the injected `ptyFactory.createPty(): IPtyLike` (no real
//     node-pty on the unit-test path — AR-11), with NO reader: `spawn` needs no window;
//   - fans each pty chunk out to every attached sink. A sink is the window's MessagePort
//     (`PortLike`, the MAIN end `port1`) wired to the pty both ways (pty output → port; port input
//     → pty.write) with its own renderer-ACK flow control (createFlowController). The pty pauses
//     while ANY sink is over its high-water mark and resumes when none is;
//   - `attach` adds a sink and `detach` removes one: neither spawns nor kills, so a viewer
//     (a mount, a reload, a second screen) comes and goes while the pty lives on. `open` is
//     "spawn if not live, then attach a window sink";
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
import { createFlowController, type FlowControlOptions, type FlowController } from './flowControl'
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
   * The one consumer is the Escape-interrupt detector: interrupting a claude turn fires
   * no hook and (when interrupted early) leaves no transcript trace, so the keypress the
   * app is already forwarding is the only evidence the session went idle. Purely an
   * observer — it cannot alter or block the write, and a throw from it is swallowed so a
   * consumer fault can never break typing. NEVER log `data` (it is what the operator is
   * typing). [pty/interruptKey.ts] `source` is the screen the key came from (a window sink:
   * `desktop`); it only labels the metric line `code=permission_answered_key`.
   */
  onInput?: (terminalId: string, data: string, source: InputSource) => void
  /** Log sink — a `code=` ONLY, NEVER a pty/session value (Guardrail #6). Defaults to
   *  console.warn. */
  log?: (message: string) => void
}

/** One attached window sink: its port and its own flow controller. Internal. */
interface WindowSink {
  id: string
  port: PortLike
  flow: FlowController
}

/** One live terminal's main-side state. Internal. */
interface LiveTerminal {
  pty: IPtyLike
  /** Every reader of the pty, by sink id. Empty is fine: the pty lives on with nobody looking. */
  sinks: Map<string, WindowSink>
  /** The sinks whose flow control has the pty paused. The pty resumes when this empties. */
  pausedBy: Set<string>
  ptyDataDisposable: { dispose(): void }
  ptyExitDisposable: { dispose(): void }
  /** The id of the MOST RECENT sink attached (its `openToken`). A cleanup-stop carrying an older
   *  token is stale and no-op'd. */
  openToken: string | undefined
  /** The output spawned before the FIRST sink attached (a launch spawns in main, ahead of the
   *  window's mount), dropped whole if it passes STARTUP_BACKLOG_MAX characters. The first attach
   *  replays it; null after that. Step 4's mirror snapshot replaces it (spec §3). */
  startupBacklog: string[] | null
  startupBacklogChars: number
  /** Guards double-teardown (exit + explicit stop racing). */
  destroyed: boolean
}

/** The most output kept for the first reader: enough for claude's startup screen. */
const STARTUP_BACKLOG_MAX = 256 * 1024

export interface TerminalManager {
  /** Spawn the pty for `terminalId` with NO reader (spec §2). A terminal that is already live is
   *  left alone (nothing re-spawns). `spec` overrides the `spawnDefaults` `file`/`args`/`cwd`/`env`
   *  for THIS spawn only — the FR-11 launch spawns raw `claude` in the picked cwd; omitted fields
   *  keep the Story-3.1 shell spawn. Returns whether the terminal is live afterwards. A spawn
   *  failure degrades to an immediate dead-terminal signal (`onExit(id, 1)`), never throws. */
  spawn(terminalId: string, spec: SpawnSpec, cols: number, rows: number): boolean
  /** Add a window sink to a LIVE terminal: it is wired to the pty both ways, with a fresh flow
   *  controller, and the stored openToken becomes the sink's id. Nothing is replaced or closed — a
   *  second attach adds a second reader. An unknown terminal closes the port and returns false. */
  attach(terminalId: string, sink: WindowSinkInput): boolean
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
  /** Resize the terminal's pty (main resizes FIRST — terminal.md). No-op for an unknown
   *  or destroyed terminal. */
  resize(terminalId: string, cols: number, rows: number): void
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

  /** Close a port; a failure logs a code and never stops the caller. */
  function closePort(port: PortLike): void {
    try {
      port.close()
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
    for (const sink of live.sinks.values()) closePort(sink.port)
    live.sinks.clear()
    live.pausedBy.clear()
    try {
      live.pty.kill()
    } catch {
      log('[c9watch][term] code=pty_kill_failed')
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

    // pty output → every sink (and account one unacked chunk on each). Re-check destroyed so a
    // late chunk during teardown is a no-op.
    const ptyDataDisposable = term.onData((data) => {
      const liveNow = terminals.get(terminalId)
      if (!liveNow || liveNow.destroyed) return
      if (liveNow.startupBacklog !== null) {
        liveNow.startupBacklog.push(data)
        liveNow.startupBacklogChars += data.length
        if (liveNow.startupBacklogChars > STARTUP_BACKLOG_MAX) {
          // Overflow: drop the WHOLE backlog, never trim the front (a replay could start inside an
          // escape sequence, spec Alternative G). The first reader starts blank, like a mid-stream
          // attach. A code only: never the content.
          liveNow.startupBacklog = null
          liveNow.startupBacklogChars = 0
          log('[c9watch][term] code=startup_backlog_overflow')
        }
      }
      for (const sink of [...liveNow.sinks.values()]) postOutput(sink, data)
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
            sink.port.postMessage(
              signaled ? { type: 'exit', exitCode, signal } : { type: 'exit', exitCode }
            )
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
      sinks: new Map(),
      pausedBy: new Set(),
      ptyDataDisposable,
      ptyExitDisposable,
      openToken: undefined,
      startupBacklog: [],
      startupBacklogChars: 0,
      destroyed: false
    })
    return true
  }

  /** One output chunk to one sink, accounted on its flow controller. */
  function postOutput(sink: WindowSink, data: string): void {
    try {
      sink.port.postMessage({ type: 'output', data })
      sink.flow.onSent()
    } catch {
      log('[c9watch][term] code=port_post_failed')
    }
  }

  function detach(terminalId: string, sinkId: string): void {
    const live = terminals.get(terminalId)
    const sink = live?.sinks.get(sinkId)
    if (live === undefined || live.destroyed || sink === undefined) return
    live.sinks.delete(sinkId)
    closePort(sink.port)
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

  /** A sink's flow controller (renderer-ACK flow control on the OUTPUT path): each chunk sent to the
   *  renderer is a backlog++; each renderer ACK is a backlog--. Crossing the high-water mark pauses
   *  the pty; draining below the low-water mark resumes it (AR-4; architecture.md:557-559). The pty
   *  is paused while ANY sink is over the mark, and resumes when none is. */
  function sinkFlow(live: LiveTerminal, sinkId: string): FlowController {
    return createFlowController({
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
    })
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
      closePort(input.port)
      return false
    }
    // The same id again (a repeat of one mount's open) replaces that one sink, nothing else.
    detach(terminalId, input.id)
    const sink: WindowSink = { id: input.id, port: input.port, flow: sinkFlow(live, input.id) }
    wireSinkPort(terminalId, live, sink)
    live.sinks.set(sink.id, sink)
    live.openToken = sink.id

    // Begin delivering queued port messages (Electron MessagePortMain needs an explicit start).
    try {
      sink.port.start()
    } catch {
      log('[c9watch][term] code=port_start_failed')
    }
    // The first reader gets what the pty printed before it came (claude's startup screen).
    const backlog = live.startupBacklog
    live.startupBacklog = null
    for (const data of backlog ?? []) postOutput(sink, data)
    return true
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
      closePort(port)
      return
    }
    attach(terminalId, { id: openToken ?? `sink-${++sinkSeq}`, port })
  }

  function resize(terminalId: string, cols: number, rows: number): void {
    const live = terminals.get(terminalId)
    if (!live || live.destroyed) return
    // Main resizes the pty FIRST (the renderer already computed cols/rows via fit() and the
    // terminal reflows after — terminal.md resize-ordering). Guard already enforced by the
    // Zod boundary; belt-and-suspenders here too. Never throws out.
    if (cols > 0 && rows > 0) {
      try {
        live.pty.resize(cols, rows)
      } catch {
        log('[c9watch][term] code=pty_resize_failed')
      }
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

  return { spawn, attach, detach, open, resize, stop, has, sinkCount, pidOf, destroyAll }
}
