// The promise map for `rpc` frames (spec §7, §9): one pending entry per id, settled by the matching
// `rpc.result`, by the timeout (`rpc_timeout`, phone side only) or by a dropped connection.
import type { RemoteErrorCode } from '@shared/remote/protocol'
import { RPC_TIMEOUT_MS } from './constants'

/** `not_connected`: the socket was not open when the call was made, or it closed before the answer.
 *  `resync_timeout`: a `resync()` got no `state.snapshot` in `motion.resyncTimeout`. */
export type RpcFailureCode = RemoteErrorCode | 'not_connected' | 'resync_timeout'

export class RpcError extends Error {
  constructor(
    readonly code: RpcFailureCode,
    readonly status: number | null,
    readonly path?: string
  ) {
    super(code)
    this.name = 'RpcError'
  }
}

export type RpcResult =
  | { ok: true; output: unknown }
  | { ok: false; status: number; code: RemoteErrorCode; path?: string | undefined }

interface Pending {
  resolve(output: unknown): void
  reject(error: RpcError): void
  timer: ReturnType<typeof setTimeout>
}

export interface RpcOptions {
  /** Sends the frame; false when the socket is not open. */
  send(id: string, command: string, input: object): boolean
  timeoutMs?: number
  newId?: () => string
}

export interface Rpc {
  call(command: string, input?: object): Promise<unknown>
  /** An `rpc.result` frame arrived. An unknown or already settled id is ignored. */
  settle(id: string, result: RpcResult): void
  /** The connection dropped: every pending call fails with `not_connected`. */
  rejectAll(): void
  pending(): number
}

export function createRpc(options: RpcOptions): Rpc {
  const timeoutMs = options.timeoutMs ?? RPC_TIMEOUT_MS
  const pending = new Map<string, Pending>()
  let seq = 0
  const newId = options.newId ?? ((): string => `r${++seq}`)

  function take(id: string): Pending | undefined {
    const entry = pending.get(id)
    if (entry === undefined) return undefined
    pending.delete(id)
    clearTimeout(entry.timer)
    return entry
  }

  return {
    call(command, input = {}) {
      return new Promise((resolve, reject) => {
        const id = newId()
        if (!options.send(id, command, input)) {
          reject(new RpcError('not_connected', null))
          return
        }
        const timer = setTimeout(() => {
          take(id)?.reject(new RpcError('rpc_timeout', null))
        }, timeoutMs)
        pending.set(id, { resolve, reject, timer })
      })
    },
    settle(id, result) {
      const entry = take(id)
      if (entry === undefined) return
      if (result.ok) entry.resolve(result.output)
      else entry.reject(new RpcError(result.code, result.status, result.path))
    },
    rejectAll() {
      for (const id of [...pending.keys()]) take(id)?.reject(new RpcError('not_connected', null))
    },
    pending: () => pending.size
  }
}
