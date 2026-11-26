// The ONE place that decides which address the remote server binds (spec 2026-11-25 §5; T-P4):
// the Tailscale address (`tailscaleAddress.ts`), or null — fail closed, `no_tailscale`. It never
// answers `0.0.0.0` or a LAN address. The only exception is the e2e profile, which binds
// 127.0.0.1 so ZAP and the e2e tests can reach the server. `tests/main/remoteBind.guard.test.ts`
// pins that no other profile can, and that no other file under `src/main/remote/` names a
// loopback or any-address literal.
import type { NetworkInterfaceInfo } from 'node:os'
import type { ProfileName } from '../profile'
import { findTailscaleIPv4 } from './tailscaleAddress'

export function remoteBindHost(
  profile: ProfileName,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>
): string | null {
  if (profile === 'e2e') return '127.0.0.1'
  return findTailscaleIPv4(interfaces)
}
