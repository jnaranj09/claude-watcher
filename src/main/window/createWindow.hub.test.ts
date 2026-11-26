// The window's hand-off to the SessionHub (spec 2026-11-25 §1): `ready-to-show` attaches the
// window's port, and `closed` runs the window's own teardown first (the smoke pty, then its
// terminals, which archives their sessions through the hub), then detaches and disposes the hub.
// Smoke mode has no hub and attaches nothing. `electron` is mocked (a process edge).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CH } from '../../shared/ipc/contract'
import type { CreateWindowDeps } from './createWindow'

const fake = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void
  const record = (into: Map<string, Handler[]>) => (event: string, fn: Handler) => {
    into.set(event, [...(into.get(event) ?? []), fn])
  }
  class Win {
    static built: Win[] = []
    readonly events = new Map<string, Handler[]>()
    readonly wcEvents = new Map<string, Handler[]>()
    readonly webContents = {
      once: record(this.wcEvents),
      on: record(this.wcEvents),
      setWindowOpenHandler: (): void => {},
      isDestroyed: (): boolean => false,
      send: vi.fn()
    }
    constructor() {
      Win.built.push(this)
    }
    on(event: string, fn: Handler): void {
      record(this.events)(event, fn)
    }
    emit(event: string): void {
      for (const fn of this.events.get(event) ?? []) fn()
    }
    emitWc(event: string): void {
      for (const fn of this.wcEvents.get(event) ?? []) fn()
    }
    isDestroyed = (): boolean => false
    isVisible = (): boolean => true
    isMaximized = (): boolean => false
    isMinimized = (): boolean => false
    isFocused = (): boolean => true
    show = vi.fn()
    loadFile = (): Promise<void> => Promise.resolve()
  }
  return { Win }
})

vi.mock('electron', () => ({ BrowserWindow: fake.Win }))

const { makeCreateWindow } = await import('./createWindow')

const order: string[] = []
const hub = {
  attachWindow: vi.fn((port: { isFocused(): boolean }) => {
    order.push('attach')
    return port
  }),
  detachWindow: vi.fn(() => order.push('detach')),
  dispose: vi.fn(() => order.push('dispose')),
  watchSnapshot: vi.fn(() => ({ sessions: [], terminals: [] }))
}

function build(smoke: boolean): InstanceType<typeof fake.Win> {
  fake.Win.built = []
  const deps = {
    smoke,
    icon: '/app/icon.png',
    preloadPath: '/app/preload.js',
    rendererSource: { kind: 'file', path: '/app/index.html' },
    quitGuardState: { isQuitting: false },
    externalLinks: { open: vi.fn() },
    ptys: new Map(),
    getSettingsStore: () => null,
    getApiLifecycle: () => null,
    getThemeLifecycle: () => null,
    getHub: () => hub,
    teardownWindowTerminals: () => order.push('terminals'),
    rendererLoaded: vi.fn()
  }
  makeCreateWindow(deps as unknown as CreateWindowDeps)()
  const win = fake.Win.built[0]
  if (win === undefined) throw new Error('no window built')
  return win
}

beforeEach(() => {
  order.length = 0
  vi.clearAllMocks()
})

describe('createWindow and the session hub', () => {
  it("attaches the window's port on ready-to-show", () => {
    const win = build(false)
    expect(hub.attachWindow).not.toHaveBeenCalled()
    win.emit('ready-to-show')
    expect(hub.attachWindow).toHaveBeenCalledTimes(1)
    expect(hub.attachWindow.mock.calls[0]?.[0].isFocused()).toBe(true)
  })

  it('sends the snapshot and the status on the FIRST load, which ends before ready-to-show', () => {
    const win = build(false)
    // The first `did-finish-load` fires before any attach: the view hears it all the same.
    win.emitWc('did-finish-load')
    expect(hub.attachWindow).not.toHaveBeenCalled()
    expect(win.webContents.send.mock.calls.map(([channel]) => channel)).toEqual([
      CH.watchSnapshot,
      CH.watchStatus
    ])
  })

  it('attaches nothing in smoke mode', () => {
    build(true).emit('ready-to-show')
    expect(hub.attachWindow).not.toHaveBeenCalled()
  })

  it('on closed: the terminals first, then detach, then dispose', () => {
    build(false).emit('closed')
    expect(order).toEqual(['terminals', 'detach', 'dispose'])
  })
})
