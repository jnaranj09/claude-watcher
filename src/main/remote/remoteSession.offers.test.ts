// The offer list on the phone's socket (file-transfer spec): `files.offers` right after `welcome`
// and `state.snapshot`, again on every offer-store change, nothing after the socket closes.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../api/testSupport'
import { MainFrameSchema, PROTOCOL_VERSION } from '../../shared/remote/protocol'
import type { FileOffer } from '../../shared/remote/files'
import { startTestRemote, type TestRemote } from './test/testRemote'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const OFFER: FileOffer = {
  id: 'a'.repeat(32),
  terminalId: 't1',
  name: 'report.pdf',
  size: 12,
  offeredAt: 5,
  state: 'open'
}

function offerRig(initial: FileOffer[]): {
  offers: { list: () => FileOffer[]; onChange: (cb: () => void) => () => void }
  set: (next: FileOffer[]) => void
  listeners: () => number
} {
  let current = initial
  const cbs = new Set<() => void>()
  return {
    offers: {
      list: () => current,
      onChange: (cb) => {
        cbs.add(cb)
        return () => void cbs.delete(cb)
      }
    },
    set: (next) => {
      current = next
      cbs.forEach((cb) => cb())
    },
    listeners: () => cbs.size
  }
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 40))

describe('files.offers', () => {
  it('follows welcome and state.snapshot with the current list', async () => {
    const o = offerRig([OFFER])
    rig = await startTestRemote({ context: makeFakeContext().ctx, offers: o.offers })
    expect((await rig.next('files.offers')).offers).toEqual([OFFER])
    expect(rig.frames().map((f) => f.type)).toEqual(['welcome', 'state.snapshot', 'files.offers'])
  })

  it('sends the new list on each store change', async () => {
    const o = offerRig([])
    rig = await startTestRemote({ context: makeFakeContext().ctx, offers: o.offers })
    expect((await rig.next('files.offers')).offers).toEqual([])
    o.set([OFFER])
    expect((await rig.next('files.offers')).offers).toEqual([OFFER])
  })

  it('a second hello does not double the subscription', async () => {
    const o = offerRig([])
    rig = await startTestRemote({ context: makeFakeContext().ctx, offers: o.offers })
    rig.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    await settle()
    expect(o.listeners()).toBe(1)
  })

  it('nothing is sent after the socket closes, and the listener is gone', async () => {
    const o = offerRig([])
    rig = await startTestRemote({ context: makeFakeContext().ctx, offers: o.offers })
    await rig.next('files.offers')
    rig.ws.close()
    await rig.closed
    await settle()
    expect(o.listeners()).toBe(0)
    const before = rig.frames().length
    o.set([OFFER])
    await settle()
    expect(rig.frames().length).toBe(before)
  })

  it('every frame the session sent parses with MainFrameSchema', async () => {
    const o = offerRig([OFFER])
    rig = await startTestRemote({ context: makeFakeContext().ctx, offers: o.offers })
    await rig.next('files.offers')
    o.set([])
    await settle()
    for (const f of rig.frames()) expect(MainFrameSchema.safeParse(f).success).toBe(true)
  })

  it('a list over the frame cap still sends: the 500 newest', async () => {
    const many: FileOffer[] = Array.from({ length: 501 }, (_, i) => ({
      ...OFFER,
      id: i.toString(16).padStart(32, '0'),
      offeredAt: i
    }))
    const o = offerRig(many)
    rig = await startTestRemote({ context: makeFakeContext().ctx, offers: o.offers })
    const sent = (await rig.next('files.offers')).offers
    expect(sent).toHaveLength(500)
    expect(sent[0]?.offeredAt).toBe(500)
    expect(sent.some((f) => f.offeredAt === 0)).toBe(false)
  })

  it('without an offer store no files.offers frame is sent', async () => {
    rig = await startTestRemote({ context: makeFakeContext().ctx })
    await settle()
    expect(rig.frames().map((f) => f.type)).toEqual(['welcome', 'state.snapshot'])
  })
})
