import { describe, it, expect } from 'vitest'
import type { NetworkInterfaceInfo } from 'node:os'
import { findTailscaleIPv4 } from './tailscaleAddress'

const v4 = (address: string, over: object = {}): NetworkInterfaceInfo[] => [
  {
    address,
    netmask: '255.255.255.255',
    family: 'IPv4',
    mac: '00:00:00:00:00:00',
    internal: false,
    cidr: `${address}/32`,
    ...over
  }
]

describe('findTailscaleIPv4', () => {
  it('uses the IPv4 address of tailscale0 inside 100.64.0.0/10', () => {
    expect(findTailscaleIPv4({ tailscale0: v4('100.101.102.103') })).toBe('100.101.102.103')
    expect(findTailscaleIPv4({ tailscale0: v4('100.64.0.1') })).toBe('100.64.0.1')
    expect(findTailscaleIPv4({ tailscale0: v4('100.127.255.254') })).toBe('100.127.255.254')
  })

  it('a 100.64 address on a non-tailscale0 interface is not used', () => {
    expect(findTailscaleIPv4({ eth0: v4('100.100.1.1'), wlan0: v4('100.64.0.9') })).toBeNull()
  })

  it('tailscale0 with an address outside 100.64.0.0/10 is not used', () => {
    expect(findTailscaleIPv4({ tailscale0: v4('100.63.255.255') })).toBeNull()
    expect(findTailscaleIPv4({ tailscale0: v4('100.128.0.0') })).toBeNull()
    expect(findTailscaleIPv4({ tailscale0: v4('192.168.1.5') })).toBeNull()
    expect(findTailscaleIPv4({ tailscale0: v4('0.0.0.0') })).toBeNull()
  })

  it('skips an IPv6 address and picks the IPv4 one on the same interface', () => {
    const both = [...v4('fd7a:115c:a1e0::1', { family: 'IPv6' }), ...v4('100.80.0.7')]
    expect(findTailscaleIPv4({ tailscale0: both })).toBe('100.80.0.7')
  })

  it('is null when there is no tailscale0 or the interface is empty', () => {
    expect(findTailscaleIPv4({})).toBeNull()
    expect(findTailscaleIPv4({ tailscale0: undefined })).toBeNull()
    expect(findTailscaleIPv4({ tailscale0: [] })).toBeNull()
  })

  it('refuses a malformed address', () => {
    expect(findTailscaleIPv4({ tailscale0: v4('100.64.0') })).toBeNull()
    expect(findTailscaleIPv4({ tailscale0: v4('100.64.0.256') })).toBeNull()
    expect(findTailscaleIPv4({ tailscale0: v4('100.64.0.1.2') })).toBeNull()
  })
})
