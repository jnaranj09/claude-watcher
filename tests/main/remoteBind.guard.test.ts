// Guard `remote-bind` (spec 2026-11-25 §5; threat T-P4): the remote server binds the Tailscale
// address, never `0.0.0.0` or a LAN address, and ONLY the e2e profile may bind loopback (so ZAP and
// the e2e tests can reach it). Every address decision is `remote/remoteBindHost.ts`; no other file
// under `src/main/remote/` may name a loopback or any-address literal, so a bind cannot be added
// beside it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import type { NetworkInterfaceInfo } from 'node:os'
import { SRC, sourceFiles } from './sourceScan'
import { remoteBindHost } from '../../src/main/remote/remoteBindHost'
import type { ProfileName } from '../../src/main/profile'

const PROFILES: ProfileName[] = ['default', 'dev', 'drive', 'e2e']
const ADDRESS_LITERAL = /['"`](?:127\.0\.0\.1|::1|localhost|0\.0\.0\.0|::)['"`]/

const lan = (name: string, address: string): NodeJS.Dict<NetworkInterfaceInfo[]> => ({
  [name]: [
    {
      address,
      netmask: '255.255.255.0',
      family: 'IPv4',
      mac: '00:00:00:00:00:00',
      internal: name === 'lo',
      cidr: `${address}/24`
    }
  ]
})

describe('remote bind', () => {
  it('only the e2e profile binds loopback; every other profile gets Tailscale or nothing', () => {
    for (const profile of PROFILES) {
      const withLoopback = remoteBindHost(profile, {
        ...lan('lo', '127.0.0.1'),
        ...lan('eth0', '192.168.1.9')
      })
      expect(withLoopback === '127.0.0.1').toBe(profile === 'e2e')
      expect(remoteBindHost(profile, lan('eth0', '192.168.1.9'))).toBe(
        profile === 'e2e' ? '127.0.0.1' : null
      )
      expect(remoteBindHost(profile, lan('eth0', '100.100.1.1'))).toBe(
        profile === 'e2e' ? '127.0.0.1' : null
      )
      expect(remoteBindHost(profile, lan('tailscale0', '100.100.1.1'))).toBe(
        profile === 'e2e' ? '127.0.0.1' : '100.100.1.1'
      )
    }
  })

  it('no file under src/main/remote/ but remoteBindHost.ts names a loopback or any-address literal', () => {
    const hits = sourceFiles()
      .filter((f) => relative(SRC, f).startsWith('main/remote/'))
      .filter((f) => !f.endsWith('remoteBindHost.ts'))
      .filter((f) => ADDRESS_LITERAL.test(readFileSync(f, 'utf8')))
      .map((f) => relative(SRC, f))
    expect(hits).toEqual([])
  })

  it('the wiring passes the profile name to the lifecycle, and nothing else decides the host', () => {
    const wire = readFileSync(`${SRC}/main/remote/wireRemote.ts`, 'utf8')
    expect(wire).toMatch(/deps\.profile \?\? PROFILE\.name/)
    expect(wire).not.toMatch(ADDRESS_LITERAL)
  })
})
