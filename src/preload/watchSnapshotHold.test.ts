// The snapshot push's hold in the preload (spec 2026-11-25 §1; the R39 pattern of the memory
// result push): main sends `CH.watchSnapshot` as the page loads, which can be before React
// subscribed. A snapshot sent before the subscribe is delivered once on subscribe; the newest
// replaces an older one; later ones go straight to subscribers.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { CH, type Channel, type WatchSnapshotPayload } from '../shared/ipc/contract'

const ipc = vi.hoisted(() => ({
  invoke: vi.fn(() => Promise.resolve()),
  on: vi.fn(),
  removeListener: vi.fn(),
  send: vi.fn()
}))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: ipc
}))

type PushListener = (evt: unknown, payload: unknown) => void
let watch: Window['watch']
let push: PushListener
let pushEvent: PushListener
let pushLaunch: PushListener
let pushCorrelated: PushListener
let preloadListens = 0

const snap = (label: string): WatchSnapshotPayload => ({
  sessions: [],
  terminals: [{ terminalId: 't', sessionId: null, label, workspaceId: 'w' }]
})

beforeAll(async () => {
  await import('./index')
  watch = window.watch
  const calls = (ipc.on.mock.calls as unknown as [Channel, PushListener][]).filter(
    ([channel]) => channel === CH.watchSnapshot
  )
  push = calls[0]?.[1] as PushListener
  preloadListens = calls.length
  const listener = (channel: Channel): PushListener =>
    (ipc.on.mock.calls as unknown as [Channel, PushListener][]).find(
      ([c]) => c === channel
    )?.[1] as PushListener
  pushEvent = listener(CH.watchEvents)
  pushLaunch = listener(CH.launchRequested)
  pushCorrelated = listener(CH.launchCorrelated)
})

describe('window.watch.onWatchSnapshot', () => {
  it('listens from the preload start, once', () => {
    expect(preloadListens).toBe(1)
  })

  it('delivers a snapshot sent before the subscribe once, and the newest only', () => {
    push({}, snap('first'))
    push({}, snap('second'))
    const got = vi.fn()
    const off = watch.onWatchSnapshot(got)
    expect(got).toHaveBeenCalledTimes(1)
    expect(got).toHaveBeenCalledWith(snap('second'))
    off()
    const again = vi.fn()
    watch.onWatchSnapshot(again)()
    expect(again).not.toHaveBeenCalled() // handed over once: not re-delivered
  })

  it('sends a later snapshot straight to every subscriber', () => {
    const a = vi.fn()
    const b = vi.fn()
    const offA = watch.onWatchSnapshot(a)
    const offB = watch.onWatchSnapshot(b)
    push({}, snap('live'))
    expect(a).toHaveBeenCalledWith(snap('live'))
    expect(b).toHaveBeenCalledWith(snap('live'))
    offA()
    offB()
  })

  it('holds what came in between an unsubscribe and the next subscribe (strict mode remount)', () => {
    watch.onWatchSnapshot(vi.fn())()
    push({}, snap('between'))
    const got = vi.fn()
    const off = watch.onWatchSnapshot(got)
    expect(got).toHaveBeenCalledWith(snap('between'))
    off()
  })

  it('drops a value that is not a plain object', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    push({}, 'nope')
    push({}, null)
    const got = vi.fn()
    watch.onWatchSnapshot(got)()
    expect(got).not.toHaveBeenCalled()
  })
})

// Deltas that arrive between the snapshot and the renderer's subscriptions (spec §1): a lost
// `session.removed` leaves a ghost card, a lost `launch:requested` a card with no terminal. The
// preload listens from its start, queues them in order, clears the queue on each new snapshot (the
// snapshot already holds their effect) and flushes after the held snapshot was handed over.
describe('deltas between the snapshot and the subscribe', () => {
  const removed = { epoch: 2, event: { type: 'session.removed', id: 's1' } }
  const flushed = (): Promise<void> => Promise.resolve()

  it('delivers a removal that came after the snapshot, after the snapshot', async () => {
    push({}, snap('s'))
    pushEvent({}, removed)
    const log: string[] = []
    const offEvents = watch.onEvents(() => log.push('delta'))
    const offSnap = watch.onWatchSnapshot(() => log.push('snapshot'))
    await flushed()
    expect(log).toEqual(['snapshot', 'delta'])
    offEvents()
    offSnap()
  })

  it('delivers the queue even when the events subscribe came after the snapshot subscribe', async () => {
    push({}, snap('s'))
    pushEvent({}, removed)
    const log: string[] = []
    const offSnap = watch.onWatchSnapshot(() => log.push('snapshot'))
    const offEvents = watch.onEvents(() => log.push('delta'))
    await flushed()
    expect(log).toEqual(['snapshot', 'delta'])
    offEvents()
    offSnap()
  })

  it('clears the queued deltas when a newer snapshot arrives', async () => {
    push({}, snap('old'))
    pushEvent({}, removed)
    push({}, snap('new'))
    const log: string[] = []
    const offEvents = watch.onEvents(() => log.push('delta'))
    const offSnap = watch.onWatchSnapshot((s) => log.push(s.terminals[0]?.label ?? ''))
    await flushed()
    expect(log).toEqual(['new'])
    offEvents()
    offSnap()
  })

  it('queues with no snapshot at all and with no subscriber, then flushes once', async () => {
    pushEvent({}, removed)
    const got = vi.fn()
    const off = watch.onEvents(got)
    await flushed()
    expect(got).toHaveBeenCalledTimes(1)
    expect(got).toHaveBeenCalledWith(removed)
    off()
    const again = vi.fn()
    watch.onEvents(again)()
    await flushed()
    expect(again).not.toHaveBeenCalled()
  })

  it('sends a delta straight to the subscribers once everything is subscribed', () => {
    const offSnap = watch.onWatchSnapshot(vi.fn())
    const got = vi.fn()
    const off = watch.onEvents(got)
    pushEvent({}, removed)
    expect(got).toHaveBeenCalledWith(removed)
    off()
    offSnap()
  })

  it('holds a delta until the held snapshot was handed over, even once subscribed', async () => {
    push({}, snap('s'))
    pushEvent({}, removed)
    const log: string[] = []
    const offEvents = watch.onEvents(() => log.push('delta'))
    await flushed()
    expect(log).toEqual([]) // the snapshot is still held: no delta before it
    const offSnap = watch.onWatchSnapshot(() => log.push('snapshot'))
    await flushed()
    expect(log).toEqual(['snapshot', 'delta'])
    offEvents()
    offSnap()
  })

  it('drops the oldest queued delta past the cap and logs the code', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    push({}, snap('s'))
    for (let epoch = 1; epoch <= 5001; epoch++) pushEvent({}, { epoch, event: removed.event })
    const epochs: number[] = []
    const offEvents = watch.onEvents((p) => epochs.push(p.epoch))
    const offSnap = watch.onWatchSnapshot(vi.fn())
    await flushed()
    expect(epochs).toHaveLength(5000)
    expect(epochs[0]).toBe(2) // epoch 1, the oldest, was dropped
    expect(epochs[4999]).toBe(5001)
    expect(warn).toHaveBeenCalledWith('[claude-watcher][preload] code=held_push_dropped')
    offEvents()
    offSnap()
    warn.mockRestore()
  })

  it('holds launch:requested and launch:correlated the same way', async () => {
    push({}, snap('s'))
    pushLaunch({}, { terminalId: 't9', label: 'x', workspaceId: 'w' })
    pushCorrelated({}, { terminalId: 't9', sessionId: 's9' })
    const launch = vi.fn()
    const correlated = vi.fn()
    const offLaunch = window.launch.onLaunchRequested(launch)
    const offCorr = window.launch.onCorrelated(correlated)
    expect(launch).not.toHaveBeenCalled() // the snapshot comes first
    const offSnap = watch.onWatchSnapshot(vi.fn())
    await flushed()
    expect(launch).toHaveBeenCalledWith({ terminalId: 't9', label: 'x', workspaceId: 'w' })
    expect(correlated).toHaveBeenCalledWith({ terminalId: 't9', sessionId: 's9' })
    offLaunch()
    offCorr()
    offSnap()
  })
})
