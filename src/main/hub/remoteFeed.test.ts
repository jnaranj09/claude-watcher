// The board feeds the remote server subscribes to (spec 2026-11-25 §7): the SAME gated, enriched
// deltas the window gets (`onBoardEvent`), and every launched session's raise (`onRaised`). Also
// the hub's phone-facing reads: `remoteSessions` (the board cards plus `terminalId`) and
// `terminalIdFor`. Real engine, real hook listener.
import { describe, it, expect, afterEach } from 'vitest'
import { RemoteDeltaSchema, RemoteSessionSchema } from '../../shared/remote/protocol'
import { EnrichedSessionUpdatedSchema } from '../../shared/schemas/watchDelta'
import { createLaunchedSet } from '../pty/launchedSet'
import { disposeHub, ID, startHub, TERMINAL } from './test/hubRig'

afterEach(disposeHub)

describe('remote feeds', () => {
  it('onBoardEvent gets the enriched update the window gets, and stops after unsubscribe', async () => {
    const { hub } = await startHub()
    const seen: Array<{ type: string; id: string; sessionName?: string }> = []
    const off = hub.onBoardEvent((p) => void seen.push(p.event as never))
    hub.renameLaunched(ID, 'renamed')
    expect(seen.at(-1)).toMatchObject({ type: 'session.updated', id: ID, sessionName: 'renamed' })
    off()
    const n = seen.length
    hub.renameLaunched(ID, 'again')
    expect(seen.length).toBe(n)
  })

  it('a card that is not launched never reaches a board subscriber', async () => {
    const { hub } = await startHub({ launchedSet: createLaunchedSet() })
    const seen: unknown[] = []
    hub.onBoardEvent((p) => void seen.push(p))
    hub.renameLaunched(ID, 'x')
    expect(seen).toEqual([])
  })

  it('a throwing subscriber never breaks the board or the other subscribers', async () => {
    const { hub } = await startHub()
    const seen: unknown[] = []
    hub.onBoardEvent(() => {
      throw new Error('boom')
    })
    hub.onBoardEvent((p) => void seen.push(p))
    hub.renameLaunched(ID, 'x')
    expect(seen).toHaveLength(1)
    expect(hub.getSession(ID)?.sessionName).toBe('x')
  })

  it('remoteSessions lists the launched cards with their terminalId and enrichment', async () => {
    const { hub } = await startHub()
    const list = hub.remoteSessions()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: ID, terminalId: TERMINAL })
    expect(typeof list[0]?.column).toBe('string')
    expect(hub.terminalIdFor(ID)).toBe(TERMINAL)
  })

  it('a card with no terminal is left out of remoteSessions', async () => {
    const { hub } = await startHub({ getLaunchService: () => null })
    expect(hub.remoteSessions()).toEqual([])
  })

  it('what the real hub builds parses through the phone schemas (one source: the board card)', async () => {
    const { hub } = await startHub()
    const seen: unknown[] = []
    hub.onBoardEvent((p) => void seen.push(p.event))
    hub.renameLaunched(ID, 'renamed')
    for (const card of hub.remoteSessions()) {
      expect(RemoteSessionSchema.safeParse(card).success).toBe(true)
    }
    const update = seen.at(-1) as { type: string }
    const delta = { ...update, terminalId: hub.terminalIdFor(ID) }
    expect(RemoteDeltaSchema.safeParse(delta).success).toBe(true)
  })

  it('RemoteSessionSchema carries every field of the board card (derived, not copied)', () => {
    const card = Object.keys(EnrichedSessionUpdatedSchema.shape).filter((k) => k !== 'type')
    expect(Object.keys(RemoteSessionSchema.shape).sort()).toEqual([...card, 'terminalId'].sort())
  })
})
