// `chat.activity` on the socket (spec 2026-12-23 phone chat composer, "Main"): one watch per
// socket, started on the viewed terminal and stopped when the socket stops viewing it. The last
// block runs the real watch with what `index.ts` passes it (`createChatActivity`).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MainFrameSchema, PROTOCOL_VERSION } from '../../shared/remote/protocol'
import { makeFakeContext } from '../api/testSupport'
import type { ActivityWatch } from '../chat/activityWatch'
import { createChatActivity } from '../chat/createChat'
import type { ScreenRead } from '../send/screenRead'
import { createRemoteSessions, type RemoteSessionDeps } from './remoteSession'
import { makeFakeHub, makeFakeSocket, makeFakeTerminals, type FakeSocket } from './test/testRemote'

afterEach(() => {
  vi.useRealTimers()
})

function sessions(activity?: RemoteSessionDeps['activity']): () => FakeSocket {
  const attach = createRemoteSessions({
    hub: makeFakeHub({ sessionIdForTerminal: () => 's1' }),
    terminals: makeFakeTerminals({ has: () => true, attachSink: () => true }),
    commands: [],
    context: makeFakeContext().ctx,
    appVersion: 'test',
    log: () => undefined,
    ...(activity === undefined ? {} : { activity })
  })
  return () => {
    const socket = makeFakeSocket()
    attach(socket, { id: 'dev', name: 'Pixel' })
    say(socket, { type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    return socket
  }
}

const say = (socket: FakeSocket, frame: unknown): void => socket.deliver(JSON.stringify(frame))
const view = (socket: FakeSocket, terminalId: string | null): void =>
  say(socket, { type: 'view', terminalId, cols: 80, rows: 24 })

/** A factory of watches that note what each was told, one list a socket. */
function spying(): { activity: NonNullable<RemoteSessionDeps['activity']>; calls: string[][] } {
  const calls: string[][] = []
  return {
    calls,
    activity: (): ActivityWatch => {
      const mine: string[] = []
      calls.push(mine)
      return {
        start: (terminalId) => void mine.push(`start ${terminalId}`),
        stop: () => void mine.push('stop')
      }
    }
  }
}

describe('a socket’s activity watch', () => {
  it('view starts it on that terminal, another view moves it, view null stops it', () => {
    const { activity, calls } = spying()
    const socket = sessions(activity)()
    view(socket, 't1')
    view(socket, 't2')
    view(socket, null)
    expect(calls).toEqual([['start t1', 'start t2', 'stop']])
  })

  it('the same terminal viewed again (a resize) leaves it running', () => {
    const { activity, calls } = spying()
    const socket = sessions(activity)()
    view(socket, 't1')
    say(socket, { type: 'view', terminalId: 't1', cols: 80, rows: 12 })
    expect(calls).toEqual([['start t1']])
    view(socket, null)
    view(socket, 't1')
    expect(calls).toEqual([['start t1', 'stop', 'start t1']])
  })

  it('close stops it', () => {
    const { activity, calls } = spying()
    const socket = sessions(activity)()
    view(socket, 't1')
    socket.emitClose()
    expect(calls[0]?.at(-1)).toBe('stop')
  })

  it('a newer hello retires the old socket’s watch, and its late close leaves the new one', () => {
    const { activity, calls } = spying()
    const open = sessions(activity)
    const old = open()
    view(old, 't1')
    const next = open()
    view(next, 't1')
    old.emitClose()
    expect(calls[0]?.at(-1)).toBe('stop')
    expect(calls[1]?.at(-1)).toBe('start t1')
  })

  it('with no activity dep no chat.activity is sent', () => {
    vi.useFakeTimers()
    const socket = sessions()()
    view(socket, 't1')
    vi.advanceTimersByTime(30_000)
    expect(socket.frames().filter((f) => f.type === 'chat.activity')).toEqual([])
  })
})

const RULE = '─'.repeat(10)
const boxScreen: ScreenRead = {
  rows: ['said', RULE, '❯', RULE].map((t) => [...t.padEnd(10)].map((ch) => ({ ch, dim: false }))),
  cursorRow: 2,
  cursorCol: 2,
  cursorHidden: false,
  cols: 10
}

describe('createChatActivity', () => {
  const framesFor = (status: 'Working' | 'Idle'): unknown[] => {
    vi.useFakeTimers()
    const read: string[] = []
    const activity = createChatActivity({
      hub: {
        sessionIdForTerminal: (t) => (t === 't1' ? 's1' : null),
        getSession: (id) => (id === 's1' ? ({ status } as never) : undefined)
      },
      terminals: {
        readScreen: (terminalId, cb) => {
          read.push(terminalId)
          cb(boxScreen)
        }
      }
    })
    const socket = sessions(activity)()
    view(socket, 't1')
    vi.advanceTimersByTime(11_000)
    socket.emitClose()
    vi.advanceTimersByTime(5000)
    expect(read).toEqual(status === 'Working' ? Array.from({ length: 11 }, () => 't1') : [])
    return socket.frames().filter((f) => f.type === 'chat.activity')
  }

  it('a Working card sends frames the schema accepts, until the socket closes', () => {
    const frames = framesFor('Working')
    expect(frames).toHaveLength(11)
    expect(frames.at(-1)).toEqual({ type: 'chat.activity', terminalId: 't1', quietMs: 10_000 })
    for (const frame of frames) expect(MainFrameSchema.safeParse(frame).success).toBe(true)
  })

  it('a card that is not Working sends none', () => {
    expect(framesFor('Idle')).toEqual([])
  })
})
