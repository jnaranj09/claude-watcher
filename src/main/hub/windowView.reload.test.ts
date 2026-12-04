// Reload recovery (spec 2026-11-25 §1): every `did-finish-load` of the window's page sends
// `CH.watchSnapshot` then `CH.watchStatus { reconnecting: false }`; a crashed renderer reloads
// (and so sends them again), at most CRASH_RELOADS_MAX times in CRASH_WINDOW_MS.
import { describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { CH, type WatchSnapshotPayload } from '../../shared/ipc/contract'
import { CRASH_RELOADS_MAX, CRASH_WINDOW_MS, createWindowView } from './windowView'

type Handler = (...args: unknown[]) => void

function fakeWindow(): {
  window: BrowserWindow
  wc: { send: ReturnType<typeof vi.fn>; reload: ReturnType<typeof vi.fn> }
  emit: (event: string, ...args: unknown[]) => void
  destroy: () => void
} {
  const handlers = new Map<string, Handler>()
  let destroyed = false
  const wc = {
    on: vi.fn((event: string, h: Handler) => void handlers.set(event, h)),
    send: vi.fn(),
    reload: vi.fn(),
    isDestroyed: () => destroyed
  }
  const window = { webContents: wc } as unknown as BrowserWindow
  return {
    window,
    wc,
    emit: (event: string, ...args: unknown[]) => handlers.get(event)?.(...args),
    destroy: () => {
      destroyed = true
    }
  }
}

const SNAPSHOT: WatchSnapshotPayload = {
  sessions: [],
  terminals: [{ terminalId: 't1', sessionId: 's1', label: 'web', workspaceId: 'w1' }]
}

describe('createWindowView reload recovery', () => {
  it('sends the snapshot, then the cold-load status, on EVERY did-finish-load', () => {
    const w = fakeWindow()
    createWindowView(w.window, () => SNAPSHOT)
    w.emit('did-finish-load')
    w.emit('did-finish-load') // the second load: a reload
    expect(w.wc.send.mock.calls).toEqual([
      [CH.watchSnapshot, SNAPSHOT],
      [CH.watchStatus, { reconnecting: false }],
      [CH.watchSnapshot, SNAPSHOT],
      [CH.watchStatus, { reconnecting: false }]
    ])
  })

  it('still sends the status when the snapshot failed its schema (null)', () => {
    const w = fakeWindow()
    createWindowView(w.window, () => null)
    w.emit('did-finish-load')
    expect(w.wc.send.mock.calls).toEqual([[CH.watchStatus, { reconnecting: false }]])
  })

  it('sends nothing to a destroyed webContents', () => {
    const w = fakeWindow()
    createWindowView(w.window, () => SNAPSHOT)
    w.destroy()
    w.emit('did-finish-load')
    expect(w.wc.send).not.toHaveBeenCalled()
  })

  it('reloads a crashed renderer so the load sends the snapshot again', () => {
    const w = fakeWindow()
    createWindowView(w.window, () => SNAPSHOT)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    w.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(w.wc.reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload a clean exit', () => {
    const w = fakeWindow()
    createWindowView(w.window, () => SNAPSHOT)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    w.emit('render-process-gone', {}, { reason: 'clean-exit' })
    expect(w.wc.reload).not.toHaveBeenCalled()
  })

  it('stops reloading a page that keeps crashing, and resumes after the window', () => {
    const w = fakeWindow()
    let at = 0
    createWindowView(
      w.window,
      () => SNAPSHOT,
      () => at
    )
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (let i = 0; i < CRASH_RELOADS_MAX + 2; i++)
      w.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(w.wc.reload).toHaveBeenCalledTimes(CRASH_RELOADS_MAX)
    at = CRASH_WINDOW_MS + 1
    w.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(w.wc.reload).toHaveBeenCalledTimes(CRASH_RELOADS_MAX + 1)
  })
})
