// The remote server's bind address (spec 2026-11-25 §5): the IPv4 address of the interface named
// `tailscale0` AND inside 100.64.0.0/10. The name check stops a carrier-grade NAT address on another
// interface; the range check stops a renamed or hostile `tailscale0`. Anything else is null, and
// the caller reports `no_tailscale` and binds nothing (fail closed). Pure: the interfaces are
// injected (`os.networkInterfaces()` at the call site).
import type { NetworkInterfaceInfo } from 'node:os'

export const TAILSCALE_INTERFACE = 'tailscale0'

/** True for a dotted IPv4 inside 100.64.0.0/10 (100.64.0.0 – 100.127.255.255). */
function inTailscaleRange(address: string): boolean {
  const parts = address.split('.')
  if (parts.length !== 4) return false
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN))
  if (octets.some((n) => !(n >= 0 && n <= 255))) return false
  const [a, b] = octets
  return a === 100 && b !== undefined && b >= 64 && b <= 127
}

export function findTailscaleIPv4(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string | null {
  for (const info of interfaces[TAILSCALE_INTERFACE] ?? []) {
    if (info.family === 'IPv4' && inTailscaleRange(info.address)) return info.address
  }
  return null
}
