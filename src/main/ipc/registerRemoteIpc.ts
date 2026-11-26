// The phone remote's IPC (spec 2026-11-25 §5, §6): the Settings → Phone panel asks for the state,
// turns the server on and off, starts a pairing and revokes the device. Each handler is one line
// over `RemoteApi` (built by `remote/wireRemote.ts`, unit-tested); the only untrusted argument is
// `set-enabled`'s, parsed here (zod-boundaries.md: renderer → main = THROW). Registered through
// `createRendererIpc`, so only the app's own renderer is answered. Never log a code, a token or a
// device name.
import { CH } from '../../shared/ipc/contract'
import {
  RemoteSetEnabledSchema,
  type RemotePairStartResult,
  type RemoteState
} from '../../shared/schemas/remote'
import type { TrustedIpc } from './trustedIpc'

/** What the channels need from the remote wiring. */
export interface RemoteApi {
  state(): RemoteState
  /** Persists the switch and applies it; throws `store_write_failed` when the disk refuses. */
  setEnabled(enabled: boolean): RemoteState
  pairStart(): RemotePairStartResult
  /** Deletes the device and closes its socket; throws `store_write_failed` (nothing changed). */
  revoke(): void
}

export function registerRemoteIpc(ipc: TrustedIpc, api: RemoteApi): void {
  ipc.handle(CH.remoteState, () => api.state())
  ipc.handle(CH.remoteSetEnabled, (_evt, raw: unknown) =>
    api.setEnabled(RemoteSetEnabledSchema.parse(raw).enabled)
  )
  ipc.handle(CH.remotePairStart, () => api.pairStart())
  ipc.handle(CH.remoteRevoke, () => api.revoke())
}
