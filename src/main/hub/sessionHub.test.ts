// The SessionHub (spec 2026-11-25 §1): session truth built ONCE for the app's life, not per window.
// These run the REAL engine (reducer, tracker, hook listener on an ephemeral port) with every
// app-global dependency faked: hook events reduce with no window attached, an attached window
// gets the board's pushes, dispose closes the hook listener, and the metric line
// `code=permission_requested` is logged once per entry into NeedsPermission, with `ts=` (a `/clear`
// rebind keeps the wait open), and after dispose the board takes no writes and no window.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { CH, type Channel } from '../../shared/ipc/contract'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { createHookChannel } from '../hooks/hookChannel'
import { createLaunchedSet } from '../pty/launchedSet'
import { createSessionHub, type SessionHub, type SessionHubDeps } from './sessionHub'
import type { WindowPort } from './windowView'
import type { ApiSeam } from '../api/apiSeam'

const ID = 'aaaaaaaa-0000-4000-8000-00000000000a'
/** claude's new id after a `/clear` in the card's terminal. */
const NEW_ID = 'aaaaaaaa-0000-4000-8000-0000000000ff'
/** The injected clock: 2026-11-25T10:00:00.000Z. */
const NOW = Date.UTC(2026, 10, 25, 10, 0, 0)
const NOW_ISO = '2026-11-25T10:00:00.000Z'

function post(port: number, path: string, body: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      }
    )
    req.on('error', reject)
    req.end(body)
  })
}

interface Rig {
  hub: SessionHub
  port: number
  token: string
  hookClosed: ReturnType<typeof vi.fn>
}

let live: SessionHub | null = null
afterEach(() => {
  live?.dispose()
  live = null
})

/** The hub on an ephemeral port, its hook listener up, with one launched card (`ID`) on the board.
 *  `over` replaces any dependency. */
async function start(over: Record<string, unknown> = {}): Promise<Rig> {
  const hookChannel = createHookChannel()
  const token = hookChannel.mint({ sessionId: ID })
  const launchedSet = createLaunchedSet()
  launchedSet.add(ID)
  const hookClosed = vi.fn()
  let bound: (port: number) => void = () => {}
  const listening = new Promise<number>((r) => (bound = r))
  /** What follows a card on `/clear` (cardState.ts `moveCardState`). */
  const follows = { rebind: vi.fn() }
  const deps = {
    hookPort: 0,
    onHookListening: (port: number) => bound(port),
    now: () => NOW,
    isSessionLive: (id: string) => id === ID,
    hookChannel,
    hookSettingsFiles: follows,
    launchedSet,
    sessionSetup: { accept: () => true, rebind: vi.fn() },
    livePastSessions: { onSession: vi.fn(), notePath: vi.fn(), onRemoved: vi.fn() },
    orphanRegistry: { claim: () => null, clear: vi.fn() },
    processSessions: {},
    serverHealth: { hookBound: vi.fn(), hookFailed: vi.fn(), hookClosed },
    getLaunchService: () => null,
    getTerminalManager: () => null,
    getShellCompanions: () => null,
    getSettingsStore: () => null,
    getTagsStore: () => null,
    getPastSessionsStore: () => null,
    requireWorkspacesStore: () => {
      throw new Error('no workspaces store in this test')
    },
    rulesSnapshot: () => ({ rules: [], brokenIds: new Set<string>() }),
    apiLog: vi.fn(),
    getGoalsStore: () => null,
    goalMcp: { tokens: follows, proposals: follows, configs: follows, endpoint: {} },
    memoryMcp: { tokens: follows, configs: follows, recall: follows, endpoint: {}, modRoutes: [] },
    memoryActivity: follows,
    getMemoryStore: () => null,
    getMemoryCommands: () => null,
    extractor: {
      stop: vi.fn(),
      stopFailed: vi.fn(),
      ended: vi.fn(),
      forget: vi.fn(),
      rebind: vi.fn()
    },
    ...over
  }
  const hub = createSessionHub(deps as unknown as SessionHubDeps)
  live = hub
  const port = await listening
  hub.upsertLaunched(launchedSession(ID))
  return { hub, port, token, hookClosed }
}

const hook = (name: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ session_id: ID, hook_event_name: name, ...extra })

/** The hub's API seam; it exists only while a window is attached. */
function seamOf(hub: SessionHub): ApiSeam {
  const seam = hub.apiSeam()
  if (seam === null) throw new Error('no seam with a window attached')
  return seam
}

/** A window port that records every push. */
function fakeWindow(): { port: WindowPort; sent: Array<[Channel, unknown]> } {
  const sent: Array<[Channel, unknown]> = []
  return {
    sent,
    port: {
      send: (channel, payload) => sent.push([channel, payload]),
      raise: vi.fn(),
      isDestroyed: () => false,
      isFocused: () => false
    }
  }
}

describe('SessionHub', () => {
  it('reduces hook events with no window attached', async () => {
    const { hub, port, token } = await start()
    expect(hub.viewers()).toEqual([])
    expect(await post(port, `/h/${token}/`, hook('UserPromptSubmit', { prompt: 'hi' }))).toBe(200)
    expect(hub.getSession(ID)?.status).toBe('Working')
    expect(hub.list().map((s) => s.id)).toEqual([ID])
    expect(hub.apiSeam()).toBeNull()
  })

  it('delivers the board to an attached window, and nothing after detach', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const { hub } = await start()
      const win = fakeWindow()
      hub.attachWindow(win.port)
      expect(hub.viewers()).toEqual([{ kind: 'window', focused: false, terminalId: null }])
      expect(hub.apiSeam()).not.toBeNull()
      vi.advanceTimersByTime(0)
      expect(win.sent).toContainEqual([CH.watchStatus, { reconnecting: false }])
      hub.renameLaunched(ID, 'renamed')
      const updates = win.sent.filter(([ch]) => ch === CH.watchEvents)
      expect(updates.at(-1)?.[1]).toMatchObject({
        event: { type: 'session.updated', id: ID, sessionName: 'renamed' }
      })
      hub.detachWindow()
      const before = win.sent.length
      hub.renameLaunched(ID, 'again')
      expect(win.sent.length).toBe(before)
      expect(hub.getSession(ID)?.sessionName).toBe('again')
      expect(hub.viewers()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('closes the hook listener on dispose', async () => {
    const { hub, port, token, hookClosed } = await start()
    hub.dispose()
    live = null
    expect(hookClosed).toHaveBeenCalledTimes(1)
    await expect(post(port, `/h/${token}/`, hook('UserPromptSubmit'))).rejects.toThrow()
    hub.dispose()
    expect(hookClosed).toHaveBeenCalledTimes(1)
  })

  it('logs permission_requested once per entry into NeedsPermission, with ts=', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
      if (typeof line === 'string') lines.push(line)
    })
    const { port, token } = await start()
    const requested = (): string[] => lines.filter((l) => l.includes('code=permission_requested'))
    const ask = hook('PermissionRequest', { tool_name: 'Bash' })
    expect(await post(port, `/h/${token}/`, ask)).toBe(200)
    // The Notification that follows 6 s later keeps the card in NeedsPermission: no second line.
    const note = hook('Notification', { notification_type: 'permission_prompt' })
    expect(await post(port, `/h/${token}/`, note)).toBe(200)
    expect(requested()).toHaveLength(1)
    expect(requested()[0]).toBe(
      `[claude-watcher][hooks] code=permission_requested session=${ID} ts=${NOW_ISO}`
    )
    // Out (the operator answered), then in again: a second entry, a second line.
    expect(await post(port, `/h/${token}/`, hook('UserPromptSubmit', { prompt: 'go' }))).toBe(200)
    expect(await post(port, `/h/${token}/`, ask)).toBe(200)
    expect(requested()).toHaveLength(2)
  })

  it('logs permission_answered_key with its source and ts=', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
      if (typeof line === 'string') lines.push(line)
    })
    const { hub, port, token } = await start()
    expect(await post(port, `/h/${token}/`, hook('PermissionRequest', { tool_name: 'Bash' }))).toBe(
      200
    )
    hub.keyLaunched(ID, '1', 'phone')
    const answered = lines.filter((l) => l.includes('code=permission_answered_key'))
    expect(answered).toHaveLength(1)
    expect(answered[0]).toBe(
      `[claude-watcher][hooks] code=permission_answered_key session=${ID} source=phone ts=${NOW_ISO}`
    )
    expect(hub.getSession(ID)?.status).toBe('Working')
  })

  it('launches through the API seam into the attached window, never into none', async () => {
    const launch = vi.fn(() => ({ terminalId: 'term-1' }))
    const { hub } = await start({
      getLaunchService: () => ({ launch, sessionIdFor: () => null }),
      requireWorkspacesStore: () => ({ activeId: () => 'ws-active' })
    })
    expect(hub.apiSeam()).toBeNull()
    const win = fakeWindow()
    hub.attachWindow(win.port)
    const seam = seamOf(hub)
    expect(seam.requestLaunch({ cwd: '/w', name: 'job' })).toEqual({
      terminalId: 'term-1',
      workspaceId: 'ws-active'
    })
    expect(seam.requestLaunch({ cwd: '/w', name: 'job', workspaceId: 'ws-2' })).toEqual({
      terminalId: 'term-1',
      workspaceId: 'ws-2'
    })
    expect(win.sent.filter(([ch]) => ch === CH.launchRequested).map(([, p]) => p)).toEqual([
      { terminalId: 'term-1', label: 'job', workspaceId: 'ws-active' },
      { terminalId: 'term-1', label: 'job', workspaceId: 'ws-2' }
    ])
    // A label the push schema refuses is dropped (PATH + CODE logged), the recipe stays registered.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(seam.requestLaunch({ cwd: '/w', name: '' }).terminalId).toBe('term-1')
    expect(errors.mock.calls.join('\n')).toContain('code=too_small')
    expect(win.sent.filter(([ch]) => ch === CH.launchRequested)).toHaveLength(2)
  })

  it('rejects a launch with no launch service, and its bind wait as spawn_timeout', async () => {
    const { hub } = await start()
    hub.attachWindow(fakeWindow().port)
    const seam = seamOf(hub)
    expect(() => seam.requestLaunch({ cwd: '/w', name: 'job' })).toThrow(
      'launch service not initialized'
    )
    await expect(seam.awaitSessionId('term-1', 10)).rejects.toThrow('spawn_timeout')
  })

  it('keeps the wait open across a /clear rebind: no second permission_requested', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
      if (typeof line === 'string') lines.push(line)
    })
    // claude's own record says the card's pty (pid 4242) now runs NEW_ID: the exact rebind proof.
    const { hub, port, token } = await start({
      getLaunchService: () => ({
        bindings: () => [{ terminalId: 'term-1', sessionId: ID }],
        rebind: vi.fn(),
        sessionIdFor: () => null,
        terminalIdFor: () => null
      }),
      getTerminalManager: () => ({ pidOf: () => 4242, has: () => true }),
      processSessions: { currentSessionIdsUnder: () => [NEW_ID], parkedUnder: () => false }
    })
    expect(await post(port, `/h/${token}/`, hook('PermissionRequest', { tool_name: 'Bash' }))).toBe(
      200
    )
    const note = JSON.stringify({
      session_id: NEW_ID,
      hook_event_name: 'Notification',
      notification_type: 'permission_prompt'
    })
    expect(await post(port, `/h/${token}/`, note)).toBe(200)
    expect(hub.getSession(ID)).toBeUndefined()
    expect(hub.getSession(NEW_ID)?.status).toBe('NeedsPermission')
    expect(lines.filter((l) => l.includes('code=permission_requested'))).toEqual([
      `[claude-watcher][hooks] code=permission_requested session=${ID} ts=${NOW_ISO}`
    ])
  })

  it('takes no board writes after dispose, and still answers reads', async () => {
    const { hub } = await start()
    hub.dispose()
    live = null
    hub.renameLaunched(ID, 'late')
    hub.upsertLaunched(launchedSession(NEW_ID))
    hub.keyLaunched(ID, '1')
    hub.removeLaunched(ID, 'archive')
    expect(hub.getSession(ID)?.sessionName).toBe('proj')
    expect(hub.hasSession(NEW_ID)).toBe(false)
    expect(hub.list().map((x) => x.id)).toEqual([ID])
  })

  it('handles no delta of a hook request that finishes after dispose', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
      if (typeof line === 'string') lines.push(line)
    })
    const { hub, port, token } = await start()
    const body = hook('PermissionRequest', { tool_name: 'Bash' })
    // Headers and half the body go in BEFORE the dispose; the rest after it: an in-flight request.
    const socket = connect(port, '127.0.0.1')
    await new Promise<void>((r) => socket.once('connect', () => r()))
    socket.write(
      `POST /h/${token}/ HTTP/1.1\r\nHost: x\r\ncontent-type: application/json\r\n` +
        `content-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body.slice(0, 10)}`
    )
    await new Promise((r) => setTimeout(r, 50))
    hub.dispose()
    live = null
    const closed = new Promise<void>((r) => socket.once('close', () => r()))
    socket.write(body.slice(10))
    socket.resume()
    await closed
    // The reducer took the hook (it answers reads), but the delta pipeline (tray, reminders, the
    // permission metric, the pushes) did not run for it.
    expect(hub.getSession(ID)?.status).toBe('NeedsPermission')
    expect(lines.filter((l) => l.includes('code=permission_requested'))).toEqual([])
  })

  it('attaches no window after dispose, and logs a code', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { hub } = await start()
    hub.dispose()
    live = null
    const win = fakeWindow()
    hub.attachWindow(win.port)
    expect(hub.window()).toBeNull()
    expect(hub.viewers()).toEqual([])
    expect(warn.mock.calls.flat()).toContain('[claude-watcher][hub] code=attach_after_dispose')
  })
})

describe('SessionHub — the remote viewer (spec §4)', () => {
  const phone = { kind: 'remote', deviceId: 'd1', terminalId: 't1', cols: 40, rows: 20 } as const

  it('lists the phone as a viewer, re-derives every size owner on each change, and clears it', async () => {
    const refreshSizeOwners = vi.fn()
    const { hub } = await start({ getTerminalManager: () => ({ refreshSizeOwners }) })
    hub.setRemoteViewer(phone)
    expect(hub.viewers()).toEqual([phone])
    expect(refreshSizeOwners).toHaveBeenCalledTimes(1)
    const win = fakeWindow()
    hub.attachWindow(win.port)
    expect(hub.viewers()).toEqual([{ kind: 'window', focused: false, terminalId: null }, phone])
    hub.setRemoteViewer(null)
    expect(hub.viewers()).toEqual([{ kind: 'window', focused: false, terminalId: null }])
    expect(refreshSizeOwners).toHaveBeenCalledTimes(2)
  })

  it('keeps the phone when the window goes, and drops it on dispose', async () => {
    const { hub } = await start()
    hub.attachWindow(fakeWindow().port)
    hub.setRemoteViewer(phone)
    hub.detachWindow()
    expect(hub.viewers()).toEqual([phone])
    hub.dispose()
    live = null
    expect(hub.viewers()).toEqual([])
  })
})
