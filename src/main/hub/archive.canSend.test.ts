// Scripted sessions (ADR 0005; F18 final review F3): archiving a card that could send keeps
// `canSend` on its Past sessions record, read off the launch override (`canSendFor`), so a Resume
// from Past sessions still gets the send tool. Real hub, real launch service, fake pty and store.
import { afterEach, describe, expect, it } from 'vitest'
import type { PastSession } from '../../shared/schemas/pastSession'
import { createLaunchService } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { disposeHub, startHub } from './test/hubRig'

afterEach(disposeHub)

async function hubWithStore(): Promise<{
  hub: Awaited<ReturnType<typeof startHub>>['hub']
  archived: PastSession[]
}> {
  let n = 0
  const launchService = createLaunchService({
    launchedSet: createLaunchedSet(),
    isDirectory: () => true,
    spawn: (sessionId) => ({ file: '/bin/true', args: [sessionId] }),
    newTerminalId: () => `arch-${++n}`,
    newSessionId: () => `cccccccc-0000-4000-8000-00000000000${++n}`
  })
  const archived: PastSession[] = []
  const spawned = new Set<string>()
  const { hub } = await startHub({
    getLaunchService: () => launchService,
    getTerminalManager: () => ({
      spawn: (terminalId: string) => (spawned.add(terminalId), true),
      pidOf: (terminalId: string) => (spawned.has(terminalId) ? 4343 : null),
      has: (terminalId: string) => spawned.has(terminalId)
    }),
    getPastSessionsStore: () => ({
      archive: (record: PastSession) => archived.push(record),
      remove: () => undefined
    }),
    requireWorkspacesStore: () => ({ activeId: () => 'ws-active' }),
    // The archive asks the goals tokens too (`tasksMarkDone`); no goal launch here.
    goalMcp: {
      tokens: { markDoneFor: () => false, rebind: () => {}, revoke: () => {} },
      proposals: { rebind: () => {}, clear: () => {} },
      configs: { rebind: () => {}, remove: () => {} },
      endpoint: {}
    }
  })
  return { hub, archived }
}

describe('archive of a launched card', () => {
  it('a scripted launch that can send keeps scripted and canSend on its record', async () => {
    const { hub, archived } = await hubWithStore()
    const { terminalId } = hub.launchAndSpawn({
      cwd: '/work/a',
      name: 'sender',
      scripted: true,
      canSend: true
    })
    const id = hub.sessionIdForTerminal(terminalId) ?? ''
    hub.removeLaunched(id, 'archive')
    expect(archived).toHaveLength(1)
    expect(archived[0]).toMatchObject({ id, scripted: true, canSend: true })
  })

  it('a plain launch archives with neither flag', async () => {
    const { hub, archived } = await hubWithStore()
    const { terminalId } = hub.launchAndSpawn({ cwd: '/work/a', name: 'plain' })
    const id = hub.sessionIdForTerminal(terminalId) ?? ''
    hub.removeLaunched(id, 'archive')
    expect(archived[0]).not.toHaveProperty('canSend')
    expect(archived[0]).not.toHaveProperty('scripted')
  })
})
