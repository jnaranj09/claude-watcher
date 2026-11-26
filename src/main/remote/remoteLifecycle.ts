// The remote server's lifecycle: an adapter over the generic listener state machine
// (`listenerLifecycle.ts`) with the two things only this listener needs (spec 2026-11-25 §5):
//   - a PRE-START CHECK: the bind address (`remoteBindHost`). No Tailscale address is the state
//     `no_tailscale` and nothing is bound (fail closed);
//   - a RETRY every 30 s while enabled and unbound, which covers the app starting before
//     `tailscaled`. The timer is cleared the moment the lifecycle is turned off or stopped.
// Never throws; log lines are `code=` only.
import type { NetworkInterfaceInfo } from 'node:os'
import type { RemoteHealth } from '../../shared/schemas/remote'
import { createListenerLifecycle, type ListenerHandle } from '../listenerLifecycle'
import type { ProfileName } from '../profile'
import { remoteBindHost } from './remoteBindHost'
import { REMOTE_TAILSCALE_RETRY_MS } from './remoteContract'

export interface RemoteLifecycle {
  /** Idempotent: bind when enabled and not bound; stop when disabled. */
  apply(settings: { enabled: boolean; port: number | null }): void
  stop(): void
  /** Where it is bound, else null. Feeds the pairing QR code. */
  address(): { host: string; port: number } | null
}

interface BindConfig {
  host: string
  port: number
}

export function createRemoteLifecycle(opts: {
  profile: ProfileName
  /** The profile's remote port (`REMOTE_PORTS`), used when the store's `port` is null. */
  profilePort: number
  interfaces: () => NodeJS.Dict<NetworkInterfaceInfo[]>
  start: (
    host: string,
    port: number,
    onListening: (port: number) => void,
    onError: (errno: string) => void
  ) => ListenerHandle
  /** Injected so tests drive the 30 s retry; default to the real timers. */
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
  log?: (message: string) => void
  onState?: (state: RemoteHealth) => void
}): RemoteLifecycle {
  const log = opts.log ?? ((m: string): void => console.warn(m))
  const report = opts.onState ?? ((): void => {})
  const setTimer = opts.setTimer ?? setTimeout
  const clearTimer = opts.clearTimer ?? clearTimeout
  let retry: ReturnType<typeof setTimeout> | null = null
  let wanted: { enabled: boolean; port: number | null } = { enabled: false, port: null }
  let bound: BindConfig | null = null

  const core = createListenerLifecycle<BindConfig>({
    tag: 'remote',
    same: (a, b) => a.host === b.host && a.port === b.port,
    start: (cfg, onListening, onError) =>
      opts.start(
        cfg.host,
        cfg.port,
        (port) => {
          bound = { host: cfg.host, port }
          onListening(port)
        },
        onError
      ),
    log,
    onState: report
  })

  function cancelRetry(): void {
    if (retry === null) return
    clearTimer(retry)
    retry = null
  }

  function apply(settings: { enabled: boolean; port: number | null }): void {
    wanted = settings
    cancelRetry()
    if (!settings.enabled) {
      bound = null
      core.apply(null)
      return
    }
    const host = remoteBindHost(opts.profile, opts.interfaces())
    if (host === null) {
      bound = null
      core.stop() // anything bound to an address that is gone ends (quiet when nothing runs) …
      log('[claude-watcher][remote] code=no_tailscale')
      report('no_tailscale') // … and this is the state the operator sees, on every retry too
      retry = setTimer(() => {
        retry = null
        apply(wanted)
      }, REMOTE_TAILSCALE_RETRY_MS)
      return
    }
    core.apply({ host, port: settings.port ?? opts.profilePort })
  }

  return {
    apply,
    stop() {
      cancelRetry()
      bound = null
      core.stop()
    },
    address: () => (core.port() === null ? null : bound)
  }
}
