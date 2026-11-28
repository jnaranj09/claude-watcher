import {
  accessSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FILE_MAX_BYTES,
  FileOfferSchema,
  OFFER_TTL_MS,
  OFFERS_PER_SESSION
} from '../../shared/remote/files'
import { createOfferStore } from './offerStore'
import type { OfferStore } from './types'

let root: string
let userData: string
let work: string
let clock: number
let counter: number

function makeStore(
  ud = userData,
  extra: { platform?: NodeJS.Platform; random?: () => string } = {}
): OfferStore {
  return createOfferStore({
    now: () => clock,
    random: extra.random ?? ((): string => (counter++).toString(16).padStart(32, '0')),
    ...(extra.platform ? { platform: extra.platform } : {}),
    userData: ud,
    fs: { realpath: realpathSync, stat: statSync, access: accessSync }
  })
}
function file(name: string, body = 'hello'): string {
  const p = join(work, name)
  writeFileSync(p, body)
  return p
}

function offerId(store: OfferStore, sessionId: string, path: string): string {
  const r = store.offer(sessionId, 't1', path)
  if (!r.ok) throw new Error('setup')
  return r.offer.id
}

beforeEach(() => {
  vi.useFakeTimers()
  root = mkdtempSync(join(tmpdir(), 'offer-store-'))
  userData = join(root, 'userData')
  work = join(root, 'work')
  mkdirSync(join(userData, 'uploads'), { recursive: true })
  mkdirSync(work)
  clock = 1_000
  counter = 1
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

describe('offer', () => {
  it('offers a regular file with its basename and size, stored under the real path', () => {
    const store = makeStore()
    const link = join(work, 'link.txt')
    const real = file('a.txt', 'hello')
    symlinkSync(real, link)
    const r = store.offer('s1', 't1', link)
    expect(r).toEqual({
      ok: true,
      offer: {
        id: '00000000000000000000000000000001',
        terminalId: 't1',
        name: 'a.txt',
        size: 5,
        offeredAt: 1_000,
        state: 'open'
      }
    })
    expect(store.open('00000000000000000000000000000001')).toEqual({
      ok: true,
      path: realpathSync(real),
      name: 'a.txt',
      size: 5
    })
  })
  it('refuses a folder, a missing path and an oversize file', () => {
    const store = makeStore()
    expect(store.offer('s1', 't1', work)).toEqual({ ok: false, code: 'not_a_file' })
    expect(store.offer('s1', 't1', join(work, 'nope'))).toEqual({ ok: false, code: 'not_found' })
    const big = file('big.bin', '')
    truncateSync(big, FILE_MAX_BYTES + 1)
    expect(store.offer('s1', 't1', big)).toEqual({ ok: false, code: 'too_large' })
    const edge = file('edge.bin', '')
    truncateSync(edge, FILE_MAX_BYTES)
    expect(store.offer('s1', 't1', edge).ok).toBe(true)
  })
  it('refuses the 21st open offer of one session, not another session', () => {
    const store = makeStore()
    const f = file('a.txt')
    for (let i = 0; i < OFFERS_PER_SESSION; i++) expect(store.offer('s1', 't1', f).ok).toBe(true)
    expect(store.offer('s1', 't1', f)).toEqual({ ok: false, code: 'offer_limit' })
    expect(store.offer('s2', 't2', f).ok).toBe(true)
  })
})

describe('fence', () => {
  it('refuses a token file under userData', () => {
    const store = makeStore()
    const token = join(userData, 'api-token')
    writeFileSync(token, 'secret')
    expect(store.offer('s1', 't1', token)).toEqual({ ok: false, code: 'not_allowed' })
  })
  it('allows a file under userData/uploads/', () => {
    const store = makeStore()
    const p = join(userData, 'uploads', 'x.txt')
    writeFileSync(p, 'x')
    expect(store.offer('s1', 't1', p).ok).toBe(true)
  })
  it('is not fooled by a sibling folder named uploads-evil', () => {
    const store = makeStore()
    mkdirSync(join(userData, 'uploads-evil'))
    const p = join(userData, 'uploads-evil', 'x.txt')
    writeFileSync(p, 'x')
    expect(store.offer('s1', 't1', p)).toEqual({ ok: false, code: 'not_allowed' })
  })
  it('refuses a symlink outside userData that points into it', () => {
    const store = makeStore()
    const token = join(userData, 'api-token')
    writeFileSync(token, 'secret')
    const link = join(work, 'innocent.txt')
    symlinkSync(token, link)
    expect(store.offer('s1', 't1', link)).toEqual({ ok: false, code: 'not_allowed' })
  })
  it('fences correctly when userData itself is a symlink', () => {
    const alias = join(root, 'alias')
    symlinkSync(userData, alias)
    const store = makeStore(alias)
    const token = join(userData, 'api-token')
    writeFileSync(token, 'secret')
    expect(store.offer('s1', 't1', join(alias, 'api-token'))).toEqual({
      ok: false,
      code: 'not_allowed'
    })
    const up = join(userData, 'uploads', 'x.txt')
    writeFileSync(up, 'x')
    expect(store.offer('s1', 't1', join(alias, 'uploads', 'x.txt')).ok).toBe(true)
  })
})

describe('fence, round 1', () => {
  it('stays closed when userData does not exist yet under a symlinked ancestor', () => {
    const realParent = join(root, 'real-parent')
    mkdirSync(realParent)
    const linkParent = join(root, 'link-parent')
    symlinkSync(realParent, linkParent)
    const ud = join(linkParent, 'ud')
    const store = makeStore(ud)
    mkdirSync(join(realParent, 'ud'))
    const token = join(realParent, 'ud', 'api-token')
    writeFileSync(token, 'secret')
    expect(store.offer('s1', 't1', token)).toEqual({ ok: false, code: 'not_allowed' })
    expect(store.offer('s1', 't1', join(ud, 'api-token'))).toEqual({
      ok: false,
      code: 'not_allowed'
    })
  })
  it('fails closed when userData cannot be resolved for another reason', () => {
    const f = file('a.txt')
    const store = createOfferStore({
      now: () => clock,
      random: () => '0'.repeat(32),
      userData,
      fs: {
        realpath: (p) => {
          if (p === userData) throw Object.assign(new Error('x'), { code: 'EACCES' })
          return realpathSync(p)
        },
        stat: statSync,
        access: accessSync
      }
    })
    expect(store.offer('s1', 't1', f)).toEqual({ ok: false, code: 'not_allowed' })
  })
  it('compares case-folded on darwin with an upper-cased userData spelling', () => {
    const token = join(userData, 'api-token')
    writeFileSync(token, 'secret')
    const upper = join(root, 'USERDATA')
    expect(makeStore(upper, { platform: 'darwin' }).offer('s1', 't1', token)).toEqual({
      ok: false,
      code: 'not_allowed'
    })
    expect(makeStore(upper, { platform: 'linux' }).offer('s1', 't1', token).ok).toBe(true)
  })
  it('handles a userData given with a trailing separator', () => {
    const store = makeStore(userData + sep)
    const token = join(userData, 'api-token')
    writeFileSync(token, 'secret')
    expect(store.offer('s1', 't1', token)).toEqual({ ok: false, code: 'not_allowed' })
    const up = join(userData, 'uploads', 'x.txt')
    writeFileSync(up, 'x')
    expect(store.offer('s1', 't1', up).ok).toBe(true)
  })
  it('does not fence a sibling folder named <userData>x', () => {
    const store = makeStore()
    mkdirSync(userData + 'x')
    const p = join(userData + 'x', 'f.txt')
    writeFileSync(p, 'x')
    expect(store.offer('s1', 't1', p).ok).toBe(true)
  })
})

describe('record validation', () => {
  it('every listed offer parses against FileOfferSchema', () => {
    const store = makeStore()
    store.offer('s1', 't1', file('a.txt'))
    store.offer('s1', 't2', file('b.txt'))
    const listed = store.list()
    expect(listed).toHaveLength(2)
    expect(listed.map((o) => FileOfferSchema.safeParse(o).success)).toEqual([true, true])
  })
  it('refuses and never stores an offer with a bad id', () => {
    const store = makeStore(userData, { random: () => 'NOT-HEX' })
    expect(store.offer('s1', 't1', file('a.txt'))).toEqual({ ok: false, code: 'not_allowed' })
    expect(store.list()).toEqual([])
  })
  it('refuses a terminal id past the schema bound', () => {
    const store = makeStore()
    expect(store.offer('s1', 't'.repeat(201), file('a.txt'))).toEqual({
      ok: false,
      code: 'not_allowed'
    })
    expect(store.list()).toEqual([])
  })
})

describe('open', () => {
  function offered(): { store: OfferStore; p: string; id: string } {
    const store = makeStore()
    const p = file('a.txt')
    return { store, p, id: offerId(store, 's1', p) }
  }
  it('is offer_not_found for an unknown id', () => {
    expect(makeStore().open('f'.repeat(32))).toEqual({ ok: false, code: 'offer_not_found' })
  })
  it('is file_gone when the file was deleted', () => {
    const { store, p, id } = offered()
    rmSync(p)
    expect(store.open(id)).toEqual({ ok: false, code: 'file_gone' })
  })
  it('is file_gone when replaced by a symlink to a folder', () => {
    const { store, p, id } = offered()
    rmSync(p)
    symlinkSync(work, p)
    expect(store.open(id)).toEqual({ ok: false, code: 'file_gone' })
  })
  it('is file_gone when replaced by a symlink to another regular file', () => {
    const { store, p, id } = offered()
    const token = join(userData, 'api-token')
    writeFileSync(token, 'secret')
    rmSync(p)
    symlinkSync(token, p)
    expect(store.open(id)).toEqual({ ok: false, code: 'file_gone' })
    const other = file('other.txt')
    rmSync(p)
    symlinkSync(other, p)
    expect(store.open(id)).toEqual({ ok: false, code: 'file_gone' })
  })
  it('is too_large when the file grew past the cap, and reports the fresh size', () => {
    const { store, p, id } = offered()
    writeFileSync(p, 'hello world')
    expect(store.open(id)).toMatchObject({ ok: true, size: 11 })
    truncateSync(p, FILE_MAX_BYTES + 1)
    expect(store.open(id)).toEqual({ ok: false, code: 'too_large' })
  })
})

describe('expiry', () => {
  it('lists an offer as expired after the TTL, and open is offer_not_found', () => {
    const store = makeStore()
    const id = offerId(store, 's1', file('a.txt'))
    clock += OFFER_TTL_MS - 1
    expect(store.list()[0]?.state).toBe('open')
    clock += 1
    expect(store.list()[0]?.state).toBe('expired')
    expect(store.open(id)).toEqual({ ok: false, code: 'offer_not_found' })
  })
  it('an expired offer does not count against the limit', () => {
    const store = makeStore()
    const f = file('a.txt')
    for (let i = 0; i < OFFERS_PER_SESSION; i++) store.offer('s1', 't1', f)
    clock += OFFER_TTL_MS
    expect(store.offer('s1', 't1', f).ok).toBe(true)
  })
  it('fires onChange from a timer at the next expiry, which does not hold the process open', () => {
    const store = makeStore()
    const listener = vi.fn()
    store.onChange(listener)
    store.offer('s1', 't1', file('a.txt'))
    listener.mockClear()
    const unref = vi.spyOn(globalThis, 'setTimeout')
    store.offer('s1', 't1', file('b.txt'))
    const handle = unref.mock.results.at(-1)?.value as { hasRef?: () => boolean } | undefined
    expect(handle?.hasRef?.()).toBe(false)
    listener.mockClear()
    clock += OFFER_TTL_MS
    vi.advanceTimersByTime(OFFER_TTL_MS)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.list().every((o) => o.state === 'expired')).toBe(true)
    // nothing left to expire: no further timer
    expect(vi.getTimerCount()).toBe(0)
  })
  it('keeps at most OFFERS_PER_SESSION expired offers per session, dropping the oldest', () => {
    const store = makeStore()
    const f = file('a.txt')
    const first = offerId(store, 's1', f)
    for (let i = 1; i < OFFERS_PER_SESSION; i++) store.offer('s1', 't1', f)
    store.offer('s2', 't2', f)
    clock += OFFER_TTL_MS
    vi.advanceTimersByTime(OFFER_TTL_MS)
    // a second round expires too: 40 expired for s1, only the 20 newest stay
    for (let i = 0; i < OFFERS_PER_SESSION; i++) store.offer('s1', 't1', f)
    clock += OFFER_TTL_MS
    vi.advanceTimersByTime(OFFER_TTL_MS)
    const list = store.list()
    expect(list.some((o) => o.id === first)).toBe(false)
    expect(list.filter((o) => o.terminalId === 't1')).toHaveLength(OFFERS_PER_SESSION)
    // s2's one expired offer never went over its own bound
    expect(list.filter((o) => o.terminalId === 't2')).toHaveLength(1)
  })
  it('a rebind that joins two sessions keeps the bound too', () => {
    const store = makeStore()
    const f = file('a.txt')
    for (let i = 0; i < OFFERS_PER_SESSION; i++) store.offer('s1', 't1', f)
    for (let i = 0; i < OFFERS_PER_SESSION; i++) store.offer('s2', 't2', f)
    clock += OFFER_TTL_MS
    vi.advanceTimersByTime(OFFER_TTL_MS)
    store.rebind('s1', 's2')
    expect(store.list()).toHaveLength(OFFERS_PER_SESSION)
    // the newest kept: s2's offers came last
    expect(store.list().every((o) => o.terminalId === 't2')).toBe(true)
  })
  it('drop clears the pending timer', () => {
    const store = makeStore()
    store.offer('s1', 't1', file('a.txt'))
    expect(vi.getTimerCount()).toBe(1)
    store.drop('s1')
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('rebind, drop, onChange', () => {
  it('rebind keeps offers under the new id; drop removes them', () => {
    const store = makeStore()
    const id = offerId(store, 's1', file('a.txt'))
    store.rebind('s1', 's2')
    expect(store.list()).toHaveLength(1)
    expect(store.open(id).ok).toBe(true)
    store.drop('s1')
    expect(store.list()).toHaveLength(1)
    store.drop('s2')
    expect(store.list()).toEqual([])
    expect(store.open(id)).toEqual({ ok: false, code: 'offer_not_found' })
  })
  it('rebind counts toward the new id limit', () => {
    const store = makeStore()
    const f = file('a.txt')
    for (let i = 0; i < OFFERS_PER_SESSION; i++) store.offer('s1', 't1', f)
    store.rebind('s1', 's2')
    expect(store.offer('s2', 't1', f)).toEqual({ ok: false, code: 'offer_limit' })
  })
  it('fires onChange on offer, rebind and drop, and stops after unsubscribe', () => {
    const store = makeStore()
    const listener = vi.fn()
    const off = store.onChange(listener)
    store.offer('s1', 't1', file('a.txt'))
    expect(listener).toHaveBeenCalledTimes(1)
    store.rebind('s1', 's2')
    expect(listener).toHaveBeenCalledTimes(2)
    store.drop('s2')
    expect(listener).toHaveBeenCalledTimes(3)
    off()
    store.offer('s1', 't1', file('b.txt'))
    expect(listener).toHaveBeenCalledTimes(3)
  })
  it('does not fire onChange for a refused offer or a drop of nothing', () => {
    const store = makeStore()
    const listener = vi.fn()
    store.onChange(listener)
    store.offer('s1', 't1', join(work, 'nope'))
    store.drop('ghost')
    store.rebind('ghost', 'g2')
    expect(listener).not.toHaveBeenCalled()
  })
})
