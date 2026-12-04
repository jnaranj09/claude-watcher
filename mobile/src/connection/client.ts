// The phone's connection client (spec §9 "JS"): one socket, owned by native code, seen here through
// `RemoteNative`. It sends `hello` on every open (native sends one too, so alerts reach a phone
// whose JS is not running; a repeated `hello` gets a fresh snapshot, which is also how a pull resyncs), parses and fans out
// main's frames, settles RPCs, and feeds the state store. No ping and no ping timer: main pings,
// the native library pongs. It never logs a frame, only a path and a code.
// `zodConfig` MUST stay the first import: zod picks JIT when a schema is built (see zodConfig.ts).
import './zodConfig'
import { PROTOCOL_VERSION, type MainFrame, type PhoneFrame } from '@shared/remote/protocol'
import { RPC_TIMEOUT_MS } from './constants'
import { encodePhoneFrame, parseMainFrame } from './frames'
import { createRpc, RpcError, type Rpc, type RpcFailureCode } from './rpc'
import { useConnectionStore, type ConnectionInput, type ConnectionState } from './state'
import { motion } from '../ui/tokens'
import { NativeStateEventSchema, type NativeStartConfig, type RemoteNative } from './transport'

export interface ClientOptions {
  native: RemoteNative
  appVersion: string
  now?: () => number
  apply?: (input: ConnectionInput, now: number) => void
  /** The state `resume` reads (default: the connection store). */
  state?: () => ConnectionState
  log?: (message: string) => void
  welcomeTimeoutMs?: number
}

export interface Client {
  /** Start the socket with a stored token. */
  connect(config: { url: string; token: string }): void
  /** The app came to the foreground: try again when the connection is not up (see `resume` below). */
  resume(): void
  /** `Try again`: stamp the time of the try, then `resume`. */
  retry(): void
  /** No token stored (or the user unpaired): stop the socket and show `notPaired`. */
  disconnect(): void
  send(frame: PhoneFrame): boolean
  /** An RPC; rejects with `RpcError` (`rpc_timeout` after 15 s, `not_connected`, or main's code). */
  request(command: string, input?: object): Promise<unknown>
  /** Pull to refresh: send `hello` and resolve on the next `state.snapshot` that arrives after the
   *  call. A second call while one is pending returns the same promise. Rejects with `RpcError`
   *  `not_connected` or `resync_timeout`. */
  resync(): Promise<void>
  /** Every main frame except `welcome` and `rpc.result` (the board, the terminal, alerts, errors). */
  onFrame(listener: (frame: MainFrame) => void): () => void
  dispose(): void
}

const LOG = '[claude-watcher][connection]'

export function createClient(options: ClientOptions): Client {
  const { native } = options
  const now = options.now ?? Date.now
  const apply = options.apply ?? ((input, at) => useConnectionStore.getState().apply(input, at))
  const log = options.log ?? ((m: string): void => console.warn(m))
  const timeoutMs = options.welcomeTimeoutMs ?? RPC_TIMEOUT_MS
  const state = options.state ?? ((): ConnectionState => useConnectionStore.getState().state)
  const listeners = new Set<(frame: MainFrame) => void>()
  let lastConfig: { url: string; token: string } | null = null
  let welcomeTimer: ReturnType<typeof setTimeout> | null = null
  let pendingResync: {
    promise: Promise<void>
    resolve: () => void
    reject: (error: RpcError) => void
    timer: ReturnType<typeof setTimeout>
  } | null = null

  const send = (frame: PhoneFrame): boolean => native.send(encodePhoneFrame(frame))
  const rpc: Rpc = createRpc({
    send: (id, command, input) => send({ type: 'rpc', id, command, input })
  })

  function clearWelcomeTimer(): void {
    if (welcomeTimer !== null) clearTimeout(welcomeTimer)
    welcomeTimer = null
  }

  function hello(): void {
    send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: options.appVersion })
    clearWelcomeTimer()
    welcomeTimer = setTimeout(() => {
      welcomeTimer = null
      apply({ type: 'welcomeTimeout' }, now())
      // The socket is open but the desktop never answered: it is half-open. Drop it and retry.
      native.reconnect()
    }, timeoutMs)
  }

  function endResync(code: RpcFailureCode | null): void {
    const pending = pendingResync
    if (pending === null) return
    pendingResync = null
    clearTimeout(pending.timer)
    if (code === null) pending.resolve()
    else {
      log(`${LOG} code=${code}`)
      pending.reject(new RpcError(code, null))
    }
  }

  function resync(): Promise<void> {
    if (pendingResync !== null) return pendingResync.promise
    const current = NativeStateEventSchema.safeParse(native.currentState())
    if (!current.success || current.data.kind !== 'open') {
      log(`${LOG} code=not_connected`)
      return Promise.reject(new RpcError('not_connected', null))
    }
    hello()
    let resolve!: () => void
    let reject!: (error: RpcError) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    const timer = setTimeout(() => endResync('resync_timeout'), motion.resyncTimeout)
    pendingResync = { promise, resolve, reject, timer }
    return promise
  }

  function onState(raw: unknown): void {
    const parsed = NativeStateEventSchema.safeParse(raw)
    if (!parsed.success) {
      log(`${LOG} code=bad_state_event path=${parsed.error.issues[0]?.path.join('.') ?? ''}`)
      return
    }
    const event = parsed.data
    apply({ type: 'transport', event }, now())
    if (event.kind === 'open') hello()
    else if (event.kind !== 'connecting') {
      clearWelcomeTimer()
      rpc.rejectAll()
      endResync('not_connected')
    }
  }

  function onFrame(json: string): void {
    const parsed = parseMainFrame(json)
    if (!parsed.ok) {
      log(`${LOG} code=${parsed.code} path=${parsed.path}`)
      return
    }
    const frame = parsed.frame
    if (frame.type === 'welcome') clearWelcomeTimer()
    apply({ type: 'frame', frame }, now())
    if (frame.type === 'rpc.result') {
      rpc.settle(
        frame.id,
        frame.ok
          ? { ok: true, output: frame.output }
          : { ok: false, status: frame.status, code: frame.code, path: frame.path }
      )
      return
    }
    if (frame.type === 'welcome') return
    if (frame.type === 'state.snapshot') endResync(null)
    for (const listener of [...listeners]) listener(frame)
  }

  function connect(config: { url: string; token: string }): void {
    lastConfig = config
    apply({ type: 'paired', hasToken: true }, now())
    const start: NativeStartConfig = {
      ...config,
      protocolVersion: PROTOCOL_VERSION,
      appVersion: options.appVersion
    }
    if (!native.start(start)) {
      log(`${LOG} code=service_start_refused`)
      apply({ type: 'transport', event: { kind: 'failed' } }, now())
      return
    }
    // A listener that attaches after the socket opened still has to greet.
    const current = NativeStateEventSchema.safeParse(native.currentState())
    if (!current.success) log(`${LOG} code=bad_state_event path=currentState`)
    else if (current.data.kind === 'open') onState(current.data)
  }

  /** Native already reconnects at once on the foreground while a socket exists. After a refused
   *  foreground-service start native has stopped and has none: start it again. `revoked`,
   *  `versionMismatch` and `badAddress` need the phone to act (pair, update): a retry cannot help. */
  function canResume(): boolean {
    const current = state()
    if (lastConfig === null || current === 'connected' || current === 'notPaired') return false
    return current !== 'revoked' && current !== 'versionMismatch' && current !== 'badAddress'
  }

  function resume(): void {
    if (!canResume() || lastConfig === null) return
    const native_ = NativeStateEventSchema.safeParse(native.currentState())
    if (native_.success && native_.data.kind === 'stopped') connect(lastConfig)
    else native.reconnect()
  }

  const offFrame = native.onFrame(onFrame)
  const offState = native.onState(onState)

  return {
    connect,
    resume,
    retry() {
      if (!canResume()) return
      apply({ type: 'tried' }, now())
      resume()
    },
    disconnect() {
      lastConfig = null
      native.stop()
      clearWelcomeTimer()
      rpc.rejectAll()
      endResync('not_connected')
      apply({ type: 'paired', hasToken: false }, now())
    },
    send,
    request: (command, input) => rpc.call(command, input),
    resync,
    onFrame(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose() {
      offFrame()
      offState()
      clearWelcomeTimer()
      rpc.rejectAll()
      endResync('not_connected')
      listeners.clear()
    }
  }
}
