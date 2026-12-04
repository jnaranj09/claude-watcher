// Spec 2026-11-25 §1 "Viewers": `isViewedAnywhere` gates only the desktop alert SOUND, so the
// desktop stays quiet while the operator works that session on the phone. The popup keeps the
// desktop rule (`isViewingSession`). The phone's alert feed (`onRaised`) is not gated by either:
// the phone applies its own skip rule. Real engine, real hook listener, fake window.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { CH, type Channel } from '../../shared/ipc/contract'
import { disposeHub, fakeWindow, ID, post, startHub, TERMINAL } from './test/hubRig'

// The desktop POPUP is an Electron `Notification`: a fake class records each one shown.
const shown = vi.hoisted(() => [] as Array<{ title: string }>)
vi.mock('electron', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Notification: class {
    static isSupported(): boolean {
      return true
    }
    constructor(opts: { title: string }) {
      shown.push(opts)
    }
    show = vi.fn()
    on = vi.fn()
  }
}))

beforeEach(() => void (shown.length = 0))
afterEach(disposeHub)

const askHook = (): string =>
  JSON.stringify({ session_id: ID, hook_event_name: 'PermissionRequest', tool_name: 'Bash' })

const raises = (sent: Array<[Channel, unknown]>): unknown[] =>
  sent
    .filter(([ch]) => ch === CH.watchEvents)
    .map(([, p]) => p as { event: { type: string } })
    .filter((p) => p.event.type === 'attention.raised')

describe('sound gate', () => {
  it('a raise on a session nobody views reaches the window (the sound) and the phone feed', async () => {
    const { hub, port, token } = await startHub()
    const win = fakeWindow()
    hub.attachWindow(win.port)
    const fed: string[] = []
    hub.onRaised((e) => void fed.push(e.id))
    expect(await post(port, `/h/${token}/`, askHook())).toBe(200)
    expect(raises(win.sent)).toHaveLength(1)
    expect(fed).toEqual([ID])
    expect(shown).toHaveLength(1)
  })

  it('a raise on the session the phone views is silent on the desktop but still fed to the phone', async () => {
    const { hub, port, token } = await startHub()
    const win = fakeWindow()
    hub.attachWindow(win.port)
    hub.setRemoteViewer({ kind: 'remote', deviceId: 'd', terminalId: TERMINAL, cols: 50, rows: 20 })
    expect(hub.isViewedAnywhere(ID)).toBe(true)
    expect(hub.isViewingSession(ID)).toBe(false) // the popup rule is the desktop's alone
    const fed: string[] = []
    hub.onRaised((e) => void fed.push(e.id))
    expect(await post(port, `/h/${token}/`, askHook())).toBe(200)
    expect(raises(win.sent)).toHaveLength(0)
    expect(fed).toEqual([ID])
    // The popup keeps the DESKTOP rule: nobody looks at it on the desktop, so it still fires.
    expect(shown).toHaveLength(1)
  })

  it('a phone viewing another terminal does not silence the desktop', async () => {
    const { hub, port, token } = await startHub()
    const win = fakeWindow()
    hub.attachWindow(win.port)
    hub.setRemoteViewer({ kind: 'remote', deviceId: 'd', terminalId: 'other', cols: 50, rows: 20 })
    expect(await post(port, `/h/${token}/`, askHook())).toBe(200)
    expect(raises(win.sent)).toHaveLength(1)
  })
})
