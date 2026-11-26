import { describe, it, expect } from 'vitest'
import type { NetworkInterfaceInfo } from 'node:os'
import { createRemoteLifecycle } from './remoteLifecycle'
import type { RemoteHealth } from '../../shared/schemas/remote'

type Ifaces = NodeJS.Dict<NetworkInterfaceInfo[]>
const tailscale = (address: string): Ifaces => ({
  tailscale0: [
    {
      address,
      netmask: '255.255.255.255',
      family: 'IPv4',
      mac: '00:00:00:00:00:00',
      internal: false,
      cidr: `${address}/32`
    }
  ]
})

function harness(profile: 'default' | 'e2e' = 'default'): {
  lc: ReturnType<typeof createRemoteLifecycle>
  ifaces: { current: Ifaces }
  starts: Array<{ host: string; port: number }>
  states: RemoteHealth[]
  timers: Array<{ fn: () => void; ms: number; cleared: boolean }>
} {
  const ifaces = { current: {} as Ifaces }
  const starts: Array<{ host: string; port: number }> = []
  const states: RemoteHealth[] = []
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = []
  const lc = createRemoteLifecycle({
    profile,
    profilePort: 9283,
    interfaces: () => ifaces.current,
    start: (host, port, onListening) => {
      starts.push({ host, port })
      onListening(port)
      return { close: () => {} }
    },
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false }
      timers.push(t)
      return t as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer: (t) => void ((t as unknown as { cleared: boolean }).cleared = true),
    log: () => {},
    onState: (s) => void states.push(s)
  })
  return { lc, ifaces, starts, states, timers }
}

describe('createRemoteLifecycle', () => {
  it('binds the Tailscale address on the profile port and reports listening', () => {
    const h = harness()
    h.ifaces.current = tailscale('100.101.102.103')
    h.lc.apply({ enabled: true, port: null })
    expect(h.starts).toEqual([{ host: '100.101.102.103', port: 9283 }])
    expect(h.states).toEqual(['starting', 'listening'])
    expect(h.lc.address()).toEqual({ host: '100.101.102.103', port: 9283 })
  })

  it('a stored port wins over the profile port', () => {
    const h = harness()
    h.ifaces.current = tailscale('100.101.102.103')
    h.lc.apply({ enabled: true, port: 40000 })
    expect(h.starts[0]?.port).toBe(40000)
  })

  it('with no Tailscale address it reports no_tailscale, binds nothing and retries in 30 s', () => {
    const h = harness()
    h.lc.apply({ enabled: true, port: null })
    expect(h.starts).toEqual([])
    expect(h.states.at(-1)).toBe('no_tailscale')
    expect(h.lc.address()).toBeNull()
    expect(h.timers).toHaveLength(1)
    expect(h.timers[0]?.ms).toBe(30_000)
    h.ifaces.current = tailscale('100.64.0.5')
    h.timers[0]?.fn()
    expect(h.starts).toEqual([{ host: '100.64.0.5', port: 9283 }])
    expect(h.states.at(-1)).toBe('listening')
  })

  it('keeps retrying while the address is still missing, and stops when turned off', () => {
    const h = harness()
    h.lc.apply({ enabled: true, port: null })
    h.timers[0]?.fn()
    expect(h.timers).toHaveLength(2)
    h.lc.apply({ enabled: false, port: null })
    expect(h.timers[1]?.cleared).toBe(true)
    expect(h.states.at(-1)).toBe('off')
  })

  it('a second apply while waiting does not stack timers', () => {
    const h = harness()
    h.lc.apply({ enabled: true, port: null })
    h.lc.apply({ enabled: true, port: null })
    expect(h.timers.filter((t) => !t.cleared)).toHaveLength(1)
  })

  it('stop clears the retry timer', () => {
    const h = harness()
    h.lc.apply({ enabled: true, port: null })
    h.lc.stop()
    expect(h.timers[0]?.cleared).toBe(true)
  })

  it('the e2e profile binds 127.0.0.1 with no Tailscale at all', () => {
    const h = harness('e2e')
    h.lc.apply({ enabled: true, port: null })
    expect(h.starts).toEqual([{ host: '127.0.0.1', port: 9283 }])
  })
})
