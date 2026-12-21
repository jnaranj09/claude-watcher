// Invariant I27 of the phone Chat view (spec 2026-12-16 "Invariants"; D32, G5, G9): the grow signal
// is wired end to end. The real `transcriptWatcher` over a fake fs (the process edge: `watch`,
// `statSync`, `stat`, `open` for `/fake-transcripts/` paths; a short poll) and the real hub: a drain
// of 0 bytes leaves `hub.transcriptGrown(id)` false; a 1-byte append makes it true by the poll and
// by the watch; a tail attached to a file that already has bytes makes it true at attach;
// `session.removed` clears it; `onTranscriptGrow` fires once per drain, and a throwing subscriber is
// logged and the others still run; the remote socket turns it into one `chat.changed { terminalId }`.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import type * as NodeFs from 'node:fs'
import type * as NodeFsPromises from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'
import { makeFakeContext } from '../api/testSupport'
import { createTranscriptWatcher, type TranscriptWatcher } from '../hooks/transcriptWatcher'
import { disposeHub, ID, post, startHub, TERMINAL } from '../hub/test/hubRig'
import { createRemoteSessions } from '../remote/remoteSession'
import { makeFakeHub, makeFakeSocket, makeFakeTerminals } from '../remote/test/testRemote'

const fake = vi.hoisted(() => {
  const PREFIX = '/fake-transcripts/'
  const files = new Map<string, Buffer>()
  const watchers: Array<{ path: string; cb: () => void; closed: boolean }> = []
  const state = { watchThrows: false }
  const isFake = (p: unknown): p is string => typeof p === 'string' && p.startsWith(PREFIX)
  const enoent = (): Error => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  const sizeOf = (p: string): number => {
    const b = files.get(p)
    if (b === undefined) throw enoent()
    return b.length
  }
  return {
    PREFIX,
    files,
    watchers,
    state,
    isFake,
    statSync: (p: string) => ({ size: sizeOf(p), isFile: () => true }),
    stat: async (p: string) => ({ size: sizeOf(p), isFile: () => true }),
    open: async (p: string) => {
      sizeOf(p)
      return {
        read: async (buffer: Buffer, offset: number, length: number, position: number) => {
          const src = files.get(p) ?? Buffer.alloc(0)
          const bytesRead = src.copy(
            buffer,
            offset,
            position,
            Math.min(src.length, position + length)
          )
          return { bytesRead, buffer }
        },
        close: async () => undefined
      }
    },
    watch: (p: string, cb: () => void) => {
      if (state.watchThrows) throw new Error('no watch here')
      const w = { path: p, cb, closed: false }
      watchers.push(w)
      return {
        close: () => {
          w.closed = true
        },
        on: () => undefined
      }
    }
  }
})

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof NodeFs>()
  return {
    ...real,
    watch: (p: string, ...rest: unknown[]) =>
      fake.isFake(p)
        ? fake.watch(p, rest.find((r) => typeof r === 'function') as () => void)
        : (real.watch as (...a: unknown[]) => unknown)(p, ...rest),
    statSync: (p: string, ...rest: unknown[]) =>
      fake.isFake(p)
        ? fake.statSync(p)
        : (real.statSync as (...a: unknown[]) => unknown)(p, ...rest)
  }
})
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof NodeFsPromises>()
  return {
    ...real,
    stat: (p: string, ...rest: unknown[]) =>
      fake.isFake(p) ? fake.stat(p) : (real.stat as (...a: unknown[]) => unknown)(p, ...rest),
    open: (p: string, ...rest: unknown[]) =>
      fake.isFake(p) ? fake.open(p) : (real.open as (...a: unknown[]) => unknown)(p, ...rest)
  }
})

const PATH = `${fake.PREFIX}session.jsonl`
const LINE = `${JSON.stringify({ type: 'user', message: { content: 'x' } })}\n`

const append = (path: string, text: string): void => {
  fake.files.set(path, Buffer.concat([fake.files.get(path) ?? Buffer.alloc(0), Buffer.from(text)]))
}
/** Every live `fs.watch` on `path` reports a change. */
const fireWatch = (path: string): void => {
  for (const w of fake.watchers) if (w.path === path && !w.closed) w.cb()
}
/** Let a drain over the fake fs (promises only) run to its end. */
const settleDrain = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise<void>((r) => setImmediate(r))
}

let watcher: TranscriptWatcher | null = null

beforeEach(() => {
  fake.files.clear()
  fake.watchers.length = 0
  fake.state.watchThrows = false
})
afterEach(() => {
  watcher?.dispose()
  watcher = null
  disposeHub()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('I27: the tail reports growth (real transcriptWatcher, fake fs)', () => {
  function tail(pollMs: number): string[] {
    const grew: string[] = []
    watcher = createTranscriptWatcher({
      onSignal: () => undefined,
      onGrow: (sessionId: string) => void grew.push(sessionId),
      pollMs
    })
    return grew
  }

  it('a drain of 0 bytes reports nothing; a 1-byte append reports once, by the watch', async () => {
    fake.files.set(PATH, Buffer.alloc(0))
    const grew = tail(1e9)
    watcher?.watch('s1', PATH)
    fireWatch(PATH)
    await settleDrain()
    expect(grew).toEqual([])
    append(PATH, 'x')
    fireWatch(PATH)
    await settleDrain()
    expect(grew).toEqual(['s1'])
  })

  it('a 1-byte append is reported by the poll when no watch is available', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    fake.state.watchThrows = true
    fake.files.set(PATH, Buffer.alloc(0))
    const grew = tail(10)
    watcher?.watch('s1', PATH)
    vi.advanceTimersByTime(10)
    await settleDrain()
    expect(grew).toEqual([])
    append(PATH, 'x')
    vi.advanceTimersByTime(10)
    await settleDrain()
    expect(grew).toEqual(['s1'])
  })

  it('a tail attached to a file that already has bytes reports once at attach', async () => {
    fake.files.set(PATH, Buffer.from(LINE))
    const grew = tail(1e9)
    watcher?.watch('s1', PATH)
    await settleDrain()
    expect(grew).toEqual(['s1'])
  })

  it('one drain of several lines reports once', async () => {
    fake.files.set(PATH, Buffer.alloc(0))
    const grew = tail(1e9)
    watcher?.watch('s1', PATH)
    append(PATH, LINE + LINE + LINE)
    fireWatch(PATH)
    await settleDrain()
    expect(grew).toEqual(['s1'])
    append(PATH, LINE)
    fireWatch(PATH)
    await settleDrain()
    expect(grew).toEqual(['s1', 's1'])
  })
})

describe('I27: the hub keeps the grown set and fans the feed out (real hub)', () => {
  const hookBody = JSON.stringify({
    session_id: ID,
    hook_event_name: 'UserPromptSubmit',
    transcript_path: PATH
  })

  it('0 bytes: not grown; a 1-byte append: grown; session.removed clears it', async () => {
    fake.files.set(PATH, Buffer.alloc(0))
    const { hub, port, token } = await startHub()
    expect(await post(port, `/h/${token}/`, hookBody)).toBe(200)
    fireWatch(PATH)
    await settleDrain()
    expect(hub.transcriptGrown(ID)).toBe(false)
    append(PATH, 'x')
    fireWatch(PATH)
    await settleDrain()
    expect(hub.transcriptGrown(ID)).toBe(true)
    hub.removeLaunched(ID, 'archive')
    expect(hub.transcriptGrown(ID)).toBe(false)
  })

  it('a file that already has bytes when the hook names it is grown at attach', async () => {
    fake.files.set(PATH, Buffer.from(LINE))
    const { hub, port, token } = await startHub()
    expect(await post(port, `/h/${token}/`, hookBody)).toBe(200)
    await settleDrain()
    expect(hub.transcriptGrown(ID)).toBe(true)
  })

  it('onTranscriptGrow fires once per drain; a throwing subscriber is logged and the others run', async () => {
    const warned: string[] = []
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      warned.push(args.map(String).join(' '))
    })
    fake.files.set(PATH, Buffer.alloc(0))
    const { hub, port, token } = await startHub()
    const fed: string[] = []
    hub.onTranscriptGrow(() => {
      throw new Error('subscriber fault')
    })
    hub.onTranscriptGrow((sessionId: string) => void fed.push(sessionId))
    expect(await post(port, `/h/${token}/`, hookBody)).toBe(200)
    append(PATH, LINE + LINE)
    fireWatch(PATH)
    await settleDrain()
    expect(fed).toEqual([ID])
    expect(warned.some((l) => l.includes('code='))).toBe(true)
    expect(warned.some((l) => l.includes('subscriber fault'))).toBe(false)
  })
})

describe('I27: the remote socket turns growth into chat.changed', () => {
  it('a grown session with a terminal sends one chat.changed { terminalId }; one without sends none', () => {
    let grow: (sessionId: string) => void = () => undefined
    const attach = createRemoteSessions({
      hub: makeFakeHub({
        terminalIdFor: (s: string) => (s === ID ? TERMINAL : null),
        onTranscriptGrow: (cb: (sessionId: string) => void) => {
          grow = cb
          return () => undefined
        }
      }),
      terminals: makeFakeTerminals(),
      commands: [],
      context: makeFakeContext().ctx,
      appVersion: 'test',
      log: () => undefined
    })
    const socket = makeFakeSocket()
    attach(socket, { id: 'dev', name: 'Pixel' })
    socket.deliver(
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    )
    grow(ID)
    grow('99999999-0000-4000-8000-000000000099')
    expect(socket.frames().filter((f) => f.type === 'chat.changed')).toEqual([
      { type: 'chat.changed', terminalId: TERMINAL }
    ])
    socket.emitClose()
  })
})
