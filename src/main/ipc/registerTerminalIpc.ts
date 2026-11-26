import { MessageChannelMain } from 'electron'
import type { MessagePortMain } from 'electron'
import * as os from 'os'
import type { ZodError } from 'zod'
import { CH } from '../../shared/ipc/contract'
import type {
  TerminalPortMainMessage,
  TerminalPortRendererMessage
} from '../../shared/ipc/contract'
// Story 3.1 (FR-10) — the embedded-terminal transport: the MAIN-side terminal manager (one
// node-pty per terminal behind the ptyFactory DI seam + the validated, flow-controlled
// MessagePort byte path) + its cross-process IPC-arg schemas (parse-and-throw at the boundary).
import { createTerminalManager, type PortLike, type TerminalManager } from '../pty/terminalManager'
import {
  TerminalOpenSchema,
  TerminalResizeSchema,
  TerminalStopSchema,
  TerminalExitSchema,
  TerminalSizeOwnerSchema
} from '../../shared/schemas/terminal'
// Story 1.4 fix — validate-at-source for the watch:status connection-state push.
// Story 2.2 — validate-at-source for the FR-9 attention:activate push.
import { ViewFocusedTerminalSchema } from '../../shared/schemas/watchDelta'
import type { LaunchService } from '../pty/launchSession'
import { removeBoundSession } from '../pty/launchRemoval'
// The orphan-companion refusal, and the companion stop after a parent's exit (unit-tested in
// shellCompanion.test.ts). The four-case open decision is terminalOpenCases.ts.
import { isOrphanCompanionId, type ShellCompanionRegistry } from '../pty/shellCompanion'
import { buildPtyEnv } from '../pty/ptyEnv'
import { interruptKeyName, isInterruptKey } from '../pty/interruptKey'
import type { OrphanRegistry } from '../hooks/sessionRebind'
import type { SessionHub } from '../hub/sessionHub'
import type { TrustedIpc } from './trustedIpc'
import {
  openTerminalCase,
  type TerminalOpenDeps,
  stopCompanionOfEndedParent,
  stopTerminalCase
} from './terminalOpenCases'

/** What the terminal-lifecycle IPC reads from the app. Values index.ts assigns after app-ready
 *  (the hub among them) are GETTERS, read at call time. */
export interface TerminalIpcDeps {
  ipc: TrustedIpc
  /** The default spawn shell (`$SHELL`). */
  shell: string
  /** The session hub; null in smoke mode (no session engine there). */
  getHub: () => SessionHub | null
  orphanRegistry: OrphanRegistry
  getTerminalManager: () => TerminalManager | null
  getLaunchService: () => LaunchService | null
  getShellCompanions: () => ShellCompanionRegistry | null
}

// Story 3.1 (FR-10) — adapt an Electron `MessagePortMain` (the MAIN end, port1) to the
// manager's tiny `PortLike` seam. The manager is transport-agnostic + unit-testable against a
// fake port (no `MessagePortMain` in jsdom — ipc.md); this is the ONE place the real port is
// adapted. The byte path (this port) is exercised by the packaged smoke. Messages are typed
// both ways: main posts `TerminalPortMainMessage` (output/exit); the renderer posts
// `TerminalPortRendererMessage` (input/ack). Electron delivers the renderer's message in
// `event.data` — we trust the SHAPE here (it is our own renderer over a private port, not the
// generic renderer→main IPC arg surface) but keep the typed projection explicit.
function adaptMessagePort(port: MessagePortMain): PortLike {
  return {
    postMessage: (message: TerminalPortMainMessage): void => port.postMessage(message),
    onMessage: (cb: (message: TerminalPortRendererMessage) => void): void => {
      port.on('message', (event) => cb(event.data as TerminalPortRendererMessage))
    },
    start: (): void => port.start(),
    close: (): void => port.close(),
    // The renderer end went away (its page reloaded or unmounted without a stop): the manager drops
    // the sink. Electron emits 'close' when the remote end disconnects.
    onClose: (cb: () => void): void => {
      port.on('close', cb)
    }
  }
}

/** The hub's two seams `openTerminalCase` reads; both null without a hub (SMOKE). */
function hubOpenSeams(hub: SessionHub | null): Pick<TerminalOpenDeps, 'spawnMinted' | 'firstOpen'> {
  return {
    spawnMinted: hub === null ? null : (id, minted) => hub.spawnMinted(id, minted),
    firstOpen: hub === null ? null : (id) => hub.consumeFirstOpen(id)
  }
}

/** `path=… code=…` of a ZodError's first issue — what a dropped message logs, never the value. */
function issueTag(error: ZodError): string {
  const issue = error.issues[0]
  return `path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
}

// Story 3.1 (FR-10) — register the terminal-lifecycle IPC ONCE (mirrors registerPtyIpc /
// registerSettingsIpc; Review-F1 single-registration so app.activate re-creating a window can
// neither throw on duplicate ipcMain.handle nor stack ipcMain.on listeners). Channels are
// CH.* consts only — never a string literal (no-literal-channels). Cross-process args are
// UNTRUSTED → parse-and-throw-typed at the boundary (zod-boundaries.md IPC-arg row); the throw
// rejects the invoke. The BYTE path rides the transferred MessagePort, NOT these channels.
export function registerTerminalIpc(deps: TerminalIpcDeps): TerminalManager {
  const {
    ipc,
    shell: SHELL,
    getHub,
    orphanRegistry,
    getTerminalManager,
    getLaunchService,
    getShellCompanions
  } = deps
  // Dead-pane push (validate at source): a malformed exit never crosses the seam. `send` is the
  // target: the attached window, or the opening webContents. UX-10 — the signal (when one ended it)
  // so the dead pane can name it. State only.
  function pushDeadPane(
    send: ((channel: typeof CH.terminalExit, payload: unknown) => void) | undefined,
    terminalId: string,
    exitCode: number,
    signal?: number
  ): void {
    const r = TerminalExitSchema.safeParse(
      signal === undefined ? { terminalId, exitCode } : { terminalId, exitCode, signal }
    )
    if (!r.success) {
      console.error(`[c9watch][term] dropped terminal:exit ${issueTag(r.error)}`)
      return
    }
    send?.(CH.terminalExit, r.data)
  }

  // Size owner push (spec 2026-11-25 §4), validated at source: a malformed event never crosses the
  // seam (code + path only). `send` is the target: the attached window, or the opening webContents.
  function pushSizeOwner(
    send: ((channel: typeof CH.terminalSizeOwner, payload: unknown) => void) | undefined,
    event: unknown
  ): void {
    const r = TerminalSizeOwnerSchema.safeParse(event)
    if (!r.success) {
      console.error(`[claude-watcher][term] dropped terminal:size-owner ${issueTag(r.error)}`)
      return
    }
    send?.(CH.terminalSizeOwner, r.data)
  }

  // Story 6.3 — FAST REMOVAL (the double-ctrl+c case): a launched claude that exits for real
  // removes its board card IMMEDIATELY — no SessionEnd hook / feed event needed. Resolve the exact
  // spawn-time binding, clear it (a later Reopen mints a fresh id + binding anyway), and route the
  // removal through the hub's board → reducer.applyHookStatus(removed) → the SAME handleDelta
  // chokepoint. Runs whether or not a window is attached: the hub owns the board. Idempotent: no
  // binding (plain shell / spawn-fail dust / already removed) → no-op; a late SessionEnd for the
  // removed id emits []. Ctrl+C twice / `/exit` / a crash — all ARCHIVE (D-3): the pty is really
  // gone, and the card's history is worth keeping unless the operator explicitly deletes it.
  function removeBoundCard(terminalId: string): void {
    const launchService = getLaunchService()
    if (launchService === null) return
    removeBoundSession(terminalId, launchService, (sessionId) => {
      getHub()?.removeLaunched(sessionId, 'archive')
    })
  }

  // Build the ONE app-global terminal manager. The pty factory + log are the DI seams (the
  // real node-pty-backed createPty is the default). onExit is the dead-terminal push: validate
  // AT SOURCE (main→renderer delta; zod-boundaries.md) then send CH.terminalExit to the attached
  // window. A failure here never throws out (never-crash). The spawned shell + sanitized env
  // mirror the Story-0.1 spike (buildPtyEnv strips the smoke vars).
  const manager = createTerminalManager({
    spawnDefaults: { file: SHELL, cwd: os.homedir(), env: buildPtyEnv() },
    // ESCAPE (and CTRL+C on a Working card, ST-4) = INTERRUPT. Probe-verified on claude 2.1.250
    // (Ctrl+C on 2.1.289): interrupting a turn fires NO hook of any kind, and when interrupted
    // early it leaves no transcript trace either —
    // claude just cancels and restores the prompt. So the keystroke the app is already
    // forwarding is the ONLY evidence the session went idle, and without it the card keeps
    // saying `Working` until the operator next uses the session.
    //
    // After an interrupt claude sits at its prompt waiting, and the operator is the one who
    // pressed the key — so this is idle-by-truth: the calm column, no notification. Guarded
    // on an ACTUAL status change (`interruptDemotes`) so a stray Escape (closing a menu) or a
    // Ctrl+C at an idle prompt cannot emit a pointless delta. Never logs `data` — that is what the operator is typing.
    onInput: (terminalId, data, source) => {
      // Only single-key chunks matter (Escape, Ctrl+C, or an answer to a permission prompt); a paste
      // or typed text is never looked up.
      if (data.length !== 1) return
      // The hub knows the session: only an app-LAUNCHED terminal has one; a plain shell has none,
      // and an Escape there is just an Escape.
      const hub = getHub()
      const sessionId = hub?.sessionIdForTerminal(terminalId) ?? null
      if (hub === null || sessionId === null) return
      if (!isInterruptKey(data)) {
        hub.keyLaunched(sessionId, data, source)
        return
      }
      // The key was SEEN on the pty. What the board then does about it is logged by
      // demoteOnInterrupt (`interrupt_key` when it demotes) — two facts, two lines.
      console.log(
        `[c9watch][pty] code=interrupt_key_seen session=${sessionId} key=${interruptKeyName(data)}`
      )
      hub.interruptLaunched(sessionId, data)
    },
    onExit: (terminalId, exitCode, signal) => {
      // Session-rebind — a dead pty can never be adopted, so drop any orphan record for it.
      // `claim` already gates on liveness, so this is hygiene (bounded memory), not correctness.
      orphanRegistry.clear(terminalId)
      // Dead-pane push FIRST, THEN the Story-6.3 card removal — the renderer receives
      // CH.terminalExit (the pane flips dead) before `session.removed` (the card vanishes).
      // With no window attached there is no pane to flip.
      const win = getHub()?.window() ?? undefined
      pushDeadPane(win && ((ch, p) => win.send(ch, p)), terminalId, exitCode, signal)
      removeBoundCard(terminalId)
      getHub()?.terminalEnded(terminalId)
      // Card shell pane — the shell dies with its parent. A session pty no longer ends on a
      // `terminal:stop` (its pane unmounting only detaches a reader), so the parent's own exit is
      // where its companion stops.
      const manager = getTerminalManager()
      if (manager !== null) stopCompanionOfEndedParent(terminalId, manager, getShellCompanions())
    },
    // The phone's view is the hub's remote viewer; the size owner is derived from it (spec §4).
    remoteView: () => {
      for (const v of getHub()?.viewers() ?? []) if (v.kind === 'remote') return v
      return null
    },
    onSizeOwner: (event) => {
      const win = getHub()?.window() ?? undefined
      pushSizeOwner(win && ((ch, p) => win.send(ch, p)), event)
    },
    // never-log-the-value: a code= ONLY, never a pty/session value (Guardrail #6).
    log: (message) => console.warn(message)
  })

  // view:focused-terminal (UX-13) — the renderer reports which terminal its focused view shows
  // (null on the board). View-state only; read by `isViewingSession` to skip the alert for the
  // session the operator is typing in. A malformed push is dropped, logged by PATH + CODE.
  ipc.on(CH.viewFocusedTerminal, (_event, raw: unknown) => {
    const parsed = ViewFocusedTerminalSchema.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      console.error(
        `[claude-watcher][view] dropped view:focused-terminal path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
      )
      return
    }
    // The hub ignores it while no window is attached: a late push after close re-adds nothing.
    getHub()?.setFocusedTerminal(parsed.data.terminalId)
  })

  // terminal:open — a window mount wants to READ a terminal. Main spawns nothing for a live one: the
  // four cases (a)-(d) are `openTerminalCase` (terminalOpenCases.ts, spec 2026-11-25 §2). For a
  // terminal that is live afterwards, create a MessageChannel, wire its MAIN end (port1) to the pty
  // as a window sink via the manager, and TRANSFER the renderer end (port2) back. The renderer
  // receives the port and rides bytes over it. The arg is parse-and-throw-typed (a malformed open
  // rejects). We use `ipcMain.on` + `event.senderFrame`/`port` transfer semantics: Electron
  // transfers ports posted back to the sender via webContents.postMessage.
  ipc.on(CH.terminalOpen, (event, raw: unknown) => {
    // We use `ipcMain.on` (not `handle`) because the open must TRANSFER a MessagePort back, which
    // rides `wc.postMessage(channel, msg, [port])` — an `invoke` handler cannot RETURN a port.
    // So failures cannot reject the invoke; instead a failure that has a VALID terminalId pushes a
    // dead-terminal signal (CH.terminalExit) so the renderer flips to the dead pane rather than
    // HANGING on a port that never arrives (code-review M-2). Parse FIRST so we hold the id even
    // when the manager isn't ready yet.
    const terminalManager = getTerminalManager()
    const wc = event.sender
    const parsed = TerminalOpenSchema.safeParse(raw)
    if (!parsed.success) {
      // never-log-the-value: PATH + CODE only. A malformed open carries no usable id, so we can
      // only drop+log it (this is a programmer error — the renderer always sends `{terminalId}`).
      console.error(`[c9watch][term] dropped terminal:open ${issueTag(parsed.error)}`)
      return
    }
    const { terminalId, openToken } = parsed.data
    const pushDead = (): void =>
      pushDeadPane((ch, p) => !wc.isDestroyed() && wc.send(ch, p), terminalId, 1)
    if (terminalManager === null) {
      // The manager isn't ready (a race against app-ready construction). Surface it as a dead
      // terminal so the renderer's open() callback path resolves to the dead pane, not a hang.
      pushDead()
      return
    }
    // Card shell pane — a shell whose parent was archived / deleted while shell:open was in flight
    // has no registry entry: spawn NOTHING (never a stray `$SHELL` in the home folder); the pane
    // goes dead, hidden with its archived frame. Decision + tests: shellCompanion.ts.
    if (isOrphanCompanionId(terminalId, getShellCompanions())) {
      console.warn('[claude-watcher][shell] code=companion_not_registered')
      pushDead()
      return
    }
    // Story 6.2 — a re-open of a LIVE terminal attaches and must NOT mint/rebind; a dead session
    // terminal is a real spawn and gets a FRESH id (a consumed --session-id is never re-used),
    // minted and carded by the hub (`spawnMinted`). Nothing here spawns a first session pty: that is
    // `hub.launchAndSpawn`, at launch.
    const hub = getHub()
    const outcome = openTerminalCase(terminalId, {
      manager: terminalManager,
      launch: getLaunchService(),
      companions: getShellCompanions(),
      ...hubOpenSeams(hub)
    })
    if (outcome === 'refused') {
      pushDead()
      return
    }
    // A failed spawn already pushed its dead-terminal signal through the manager's onExit.
    if (outcome === 'spawn_failed') return
    const { port1, port2 } = new MessageChannelMain()
    // Story 5.6 — the sink is named by the openToken, so a mount's own cleanup-stop finds its sink,
    // and a stale cleanup-stop (carrying an older token) self-identifies as a no-op.
    terminalManager.attach(terminalId, { id: openToken, port: adaptMessagePort(port1) })
    // A window mounting while the phone owns the size (a reload) missed the push: say it again.
    const owner = terminalManager.sizeOwnerOf(terminalId)
    if (owner !== null && owner.owner === 'phone') {
      pushSizeOwner((ch, p) => !wc.isDestroyed() && wc.send(ch, p), owner)
    }
    // Transfer port2 to the renderer, ECHOING the renderer's per-open `openToken` (Story 5.4)
    // alongside the terminalId so the renderer can pair THIS port to THIS open. The token
    // disambiguates a re-open of the SAME terminalId (a StrictMode dev double-mount, a reload, or
    // Reopen): without it the renderer's one-shot listener could pair the STALE (already-closed)
    // port from the prior open and ignore the live one → a blank terminal. The renderer listens on
    // CH.terminalOpen for the `{ terminalId, openToken }` payload + `ports[0]`.
    if (!wc.isDestroyed()) wc.postMessage(CH.terminalOpen, { terminalId, openToken }, [port2])
  })

  // terminal:resize — main resizes the pty FIRST (the renderer already computed cols/rows via
  // fit(); terminal.md). UNTRUSTED arg → parse-and-throw-typed (this is an invoke so a reject
  // surfaces to the renderer). An out-of-range dim FAILS CLOSED.
  ipc.handle(CH.terminalResize, (_event, raw: unknown) => {
    const terminalManager = getTerminalManager()
    if (terminalManager === null) throw new Error('terminal manager not initialized')
    const { terminalId, cols, rows } = TerminalResizeSchema.parse(raw)
    // The hub keeps the latest size any terminal reported: the next spawn starts there.
    getHub()?.noteDesktopSize(cols, rows)
    terminalManager.resize(terminalId, cols, rows)
  })

  // terminal:stop — a window mount is done READING a terminal (its pane unmounted, a reload).
  // UNTRUSTED arg → parse-and-throw-typed.
  //
  // A SESSION terminal (it has a launch recipe) only loses that mount's reader (`detach`): its pty
  // outlives its viewers and ends only on Archive, Delete, claude exiting or quit (spec §2). So an
  // unmount can no longer archive a card, and the shell companion no longer stops here: it stops
  // with its parent's Archive, Delete or exit. A plain shell (a companion, a `#terminals` host) has
  // nobody to outlive for: closing its pane ends its shell, as it always did (`stop`).
  //
  // Story 5.6 — the optional openToken names the mount's sink. A STALE token (a superseded
  // StrictMode cleanup-stop) detaches its own dead sink and the manager no-ops the kill, so the
  // surviving mount's pty stays alive. Omitted (a tokenless stop) → a session terminal keeps every
  // reader (nothing names one), a plain shell is killed unconditionally.
  ipc.handle(CH.terminalStop, (_event, raw: unknown) => {
    const terminalManager = getTerminalManager()
    if (terminalManager === null) throw new Error('terminal manager not initialized')
    const { terminalId, openToken } = TerminalStopSchema.parse(raw)
    stopTerminalCase(terminalId, openToken, {
      manager: terminalManager,
      isSession: getLaunchService()?.peekSpawnOverride(terminalId) != null
    })
    // Story 5.4 — do NOT drop the launch's spawn-override here. This handler fires on EVERY
    // EmbeddedTerminal unmount, INCLUDING the transient unmount React StrictMode performs in dev
    // (mount → cleanup → mount). The spawn-override (the Reopen recipe) is kept for the life of
    // the process.
  })

  return manager
}
