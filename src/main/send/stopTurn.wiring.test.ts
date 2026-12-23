// Stop against the parts main wires it to (spec 2026-12-22 "Main: Stop"): the real terminal
// manager, its key hooks, the hub and the send core, over a fake pty that draws claude's input
// box. It is why Stop writes through `input`: an interrupt fires no hook, so the key observer is
// what moves the card to idle, and what ends a send in flight.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHookChannel } from '../hooks/hookChannel'
import { createSessionHub, type SessionHub, type SessionHubDeps } from '../hub/sessionHub'
import { terminalInputHooks } from '../ipc/terminalEvents'
import { createLaunchService } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { createOperatorInput } from '../pty/operatorInput'
import type { IPtyLike } from '../pty/ptyFactory'
import { createTerminalManager, type TerminalManager } from '../pty/terminalManager'
import type { GuardedSendCard } from './guardedSend'
import { createSendWiring } from './sendWiring'
import { createStopTurn } from './stopTurn'

const SESSION = 'aaaaaaaa-0000-4000-8000-00000000000a'
const COLS = 120
const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

/** claude's input box as it draws it, holding `text` (empty: a dim placeholder). */
function box(text: string): string {
  const rule = '─'.repeat(COLS)
  const drawn = text === '' ? '\x1b[2mTry "fix the test"\x1b[22m' : text
  return `\x1b[2J\x1b[H${rule}\r\n❯ ${drawn}\r\n${rule}\x1b[2;${3 + text.length}H`
}

let live: SessionHub | null = null
afterEach(() => {
  live?.dispose()
  live = null
})

/** One launched `Working` card whose pty shows claude's empty box, then each paste. */
function rig(): {
  hub: SessionHub
  manager: TerminalManager
  terminalId: string
  writes: string[]
  status: () => string | undefined
  stop: ReturnType<typeof createStopTurn>
  send: ReturnType<typeof createSendWiring>
  /** Fire the send core's pending poll timers. */
  tick: () => void
} {
  const writes: string[] = []
  let draw: (data: string) => void = () => undefined
  const pty: IPtyLike = {
    pid: 4242,
    onData: (cb) => {
      draw = cb
      return { dispose: () => undefined }
    },
    onExit: () => ({ dispose: () => undefined }),
    write: (data) => {
      writes.push(data)
      if (!data.startsWith(PASTE_START)) return
      draw(box(data.slice(PASTE_START.length, -PASTE_END.length)))
    },
    resize: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    kill: () => undefined
  }
  const operatorInput = createOperatorInput(() => Date.now())
  let hub: SessionHub | null = null
  const manager = createTerminalManager({
    ptyFactory: () => pty,
    spawnDefaults: { file: '/bin/bash' },
    onExit: vi.fn(),
    log: () => undefined,
    ...terminalInputHooks(operatorInput, () => hub)
  })
  const launchedSet = createLaunchedSet()
  const launchService = createLaunchService({
    launchedSet,
    isDirectory: () => true,
    spawn: () => ({ file: '/bin/bash', args: [] }),
    newTerminalId: () => 'launch-1',
    newSessionId: () => SESSION
  })
  const follows = { rebind: vi.fn() }
  const deps = {
    hookPort: 0,
    now: () => Date.now(),
    isSessionLive: () => false,
    hookChannel: createHookChannel(),
    hookSettingsFiles: follows,
    launchedSet,
    sessionSetup: { accept: () => true, rebind: vi.fn() },
    livePastSessions: { onSession: vi.fn(), notePath: vi.fn(), onRemoved: vi.fn() },
    orphanRegistry: { claim: () => null, clear: vi.fn() },
    processSessions: {},
    serverHealth: { hookBound: vi.fn(), hookFailed: vi.fn(), hookClosed: vi.fn() },
    getLaunchService: () => launchService,
    getTerminalManager: () => manager,
    getShellCompanions: () => null,
    getSettingsStore: () => null,
    getTagsStore: () => null,
    getPastSessionsStore: () => null,
    requireWorkspacesStore: () => ({ activeId: () => 'ws-active' }),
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
    }
  }
  const built = createSessionHub(deps as unknown as SessionHubDeps)
  hub = built
  live = built
  const { terminalId } = built.launchAndSpawn({ cwd: '/home/op/proj', name: 'work' })
  built.reducer.applyHookStatus(SESSION, { kind: 'status', status: 'Working' })
  draw(box(''))

  const card = (id: string): GuardedSendCard | null => {
    const sessionId = built.sessionIdForTerminal(id)
    const session = sessionId === null ? undefined : built.getSession(sessionId)
    if (sessionId === null || session === undefined) return null
    return {
      scripted: session.scripted === true,
      status: session.status,
      questionOpen: built.questionOpenFor(sessionId)
    }
  }
  const stop = createStopTurn({
    card,
    readScreen: (id, cb) => manager.readScreen(id, cb),
    lastOperatorWriteAt: (id) => operatorInput.lastWriteAt(id),
    input: (id, data) => manager.input(id, data, 'phone'),
    now: () => Date.now(),
    log: () => undefined
  })
  const timers: Array<() => void> = []
  const send = createSendWiring({
    hub: () => built,
    terminals: () => manager,
    operatorInput,
    version: { last: () => '2.1.356 (Claude Code)', read: () => null },
    timers: {
      now: () => Date.now(),
      setTimeout: (fn) => timers.push(fn),
      clearTimeout: () => undefined
    },
    log: () => undefined
  })
  return {
    hub: built,
    manager,
    terminalId,
    writes,
    status: () => built.getSession(SESSION)?.status,
    stop,
    send,
    tick: () => {
      for (const fn of timers.splice(0)) fn()
    }
  }
}

describe('Stop on the real terminal manager, key hooks and hub', () => {
  it('writes one Esc and the card moves to WaitingForInput', async () => {
    const r = rig()
    expect(r.status()).toBe('Working')
    expect(await r.stop.stop(r.terminalId)).toEqual({ ok: true })
    expect(r.writes).toEqual(['\x1b'])
    expect(r.status()).toBe('WaitingForInput')
  })

  it('between the paste and the Enter it ends the send with send_left_in_box and no Enter', async () => {
    const r = rig()
    const sent = r.send.sendFromPhone(r.terminalId, 'claim 3')
    await vi.waitFor(() => expect(r.writes).toHaveLength(1))
    expect(await r.stop.stop(r.terminalId)).toEqual({ ok: true })
    r.tick()
    expect(await sent).toEqual({ ok: false, code: 'send_left_in_box' })
    expect(r.writes).toEqual(['\x1b[200~claim 3\x1b[201~', '\x1b'])
  })

  // The same send with no Stop presses Enter: the box the fake pty draws is one the core confirms.
  it('without a Stop that send presses Enter', async () => {
    const r = rig()
    const sent = r.send.sendFromPhone(r.terminalId, 'claim 3')
    await vi.waitFor(() => expect(r.writes).toHaveLength(1))
    r.tick()
    expect(await sent).toEqual({ ok: true })
    expect(r.writes).toEqual(['\x1b[200~claim 3\x1b[201~', '\r'])
  })
})
