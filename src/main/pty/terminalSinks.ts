// Spec 2026-11-25 §3 — the READERS of a pty. `terminalManager` fans every output chunk to its sinks
// and gives each a screen snapshot first (`terminalMirror`). Two kinds:
//   - a WINDOW sink is the renderer's MessagePort with its renderer-ACK flow control (unchanged:
//     pause at 100 unacked chunks, resume at 20). A snapshot counts as one sent chunk. ONLY a window
//     sink may pause the pty;
//   - a REMOTE sink (the phone's WebSocket) never pauses the pty (T-P7). When the socket's
//     `bufferedAmount` passes the high mark it stops posting; once the socket is below the low mark
//     the manager gives it a fresh snapshot and it is live again (`code=remote_sink_resync`).
// Pure: the port, the socket and the clock are injected, so no Electron and no `ws` import here.
import type { TerminalPortMainMessage } from '../../shared/ipc/contract'
import { createFlowController, type FlowControlOptions, type FlowController } from './flowControl'
import type { PortLike } from './terminalManager'

/** Resync high / low mark, in bytes of the socket's `bufferedAmount` (spec Constants table). */
export const REMOTE_HIGH_MARK = 1024 * 1024
export const REMOTE_LOW_MARK = 64 * 1024

/** One reader of a pty. `state` is the snapshot sequence's: `buffering` collects chunks (held by the
 *  manager) until the snapshot is posted, then `live`. */
export interface Sink {
  readonly id: string
  readonly kind: 'window' | 'remote'
  state: 'buffering' | 'live'
  /** Deliver one message. Never throws into the caller's loop for a dead transport: the manager
   *  wraps it. */
  post(message: TerminalPortMainMessage): void
  /** Release the transport. Idempotent. */
  close(): void
  /** True when a stalled sink's socket has drained below the low mark and it needs a new snapshot.
   *  A window sink is never due. */
  resyncDue(): boolean
}

export interface WindowSink extends Sink {
  readonly kind: 'window'
  readonly port: PortLike
  readonly flow: FlowController
}

/** The window's sink: `port` is the MAIN end of its MessagePort; `flow` carries the pause and
 *  resume levers of the pty. */
export function createWindowSink(id: string, port: PortLike, flow: FlowControlOptions): WindowSink {
  const controller = createFlowController(flow)
  return {
    id,
    kind: 'window',
    state: 'live',
    port,
    flow: controller,
    post(message) {
      port.postMessage(message)
      // One unacked chunk per renderer write: output and snapshot are both written and acked.
      if (message.type === 'output' || message.type === 'snapshot') controller.onSent()
    },
    close() {
      port.close()
    },
    resyncDue: () => false
  }
}

export interface RemoteSink extends Sink {
  readonly kind: 'remote'
}

/** The phone's sink. `send` hands a message to the socket; `bufferedAmount` is the socket's unsent
 *  bytes. It holds no pause lever: a slow phone costs itself a resync, never the desktop a stall. */
export function createRemoteSink(
  id: string,
  send: (message: TerminalPortMainMessage) => void,
  bufferedAmount: () => number,
  onClose?: () => void
): RemoteSink {
  let stalled = false
  let closed = false
  return {
    id,
    kind: 'remote',
    state: 'live',
    post(message) {
      if (message.type === 'exit') {
        send(message) // the terminal ended: the phone must hear it whatever the socket holds
        return
      }
      if (message.type === 'snapshot') {
        stalled = false // the snapshot is the whole screen: what was dropped no longer matters
        send(message)
        return
      }
      if (stalled) return
      send(message)
      if (bufferedAmount() > REMOTE_HIGH_MARK) stalled = true
    },
    close() {
      if (closed) return
      closed = true
      onClose?.()
    },
    resyncDue: () => stalled && bufferedAmount() < REMOTE_LOW_MARK
  }
}
