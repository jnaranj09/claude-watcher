// Invariant I8b (and its (a), (b)) of the phone Chat view (spec 2026-12-16 "Invariants", "Phone";
// D3, E2, model ChatSync3 `FreshWhenQuiet`, `FailedIsIdle`): newest pulls are single-flight. Pushes
// every 250 ms over a fake link of 300 ms latency: every answer is applied, the view advances while
// pushes continue, and at most one newest pull is in flight; two asks during one pull cause exactly
// one more pull. (a) a pull in flight, an ask (`dirty`), the call rejects `not_connected`, then
// `welcome` → `inFlight` false and exactly one `chat.page` frame after the failure; (b) `rpc_timeout`
// with no `dirty` → Failed, then the next `chat.changed` → exactly one pull.
// The fake client stands for the real one: `request` on a dropped link rejects `not_connected` at
// once and sends no frame; `welcome` reaches the phone as the connection store's frame (the real
// client never hands `welcome` to `onFrame`). Fake timers.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatItem, ChatPage, ChatTarget } from '@shared/remote/chat'
import { PROTOCOL_VERSION, type MainFrame } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindChat } from './chatBinding'
import { useChatStore } from './chatStore'

const S1 = '0f170000-0000-4000-8000-0000000000a1'
const KEY = 'live:t1'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const LATENCY = 300

const uuid = (n: number): string => `0f170000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const answer = (n: number): ChatItem => ({
  kind: 'answer',
  id: `${n * 100}:${uuid(n)}`,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: `a${n}` }] }],
  blocksCut: false,
  raw: `a${n}`,
  cut: false
})
const nOf = (id: string | undefined): number => Number((id ?? '0:').split(':')[0]) / 100

type Entry = { items: ChatItem[]; phase: string; inFlight: boolean; dirty: boolean }
const entry = (): Entry =>
  (useChatStore.getState() as unknown as { entries: Record<string, Entry> }).entries[KEY] as Entry
const newestShown = (): number => nOf(entry().items[entry().items.length - 1]?.id)

/** A link: `up` sends a frame and answers after `LATENCY` with the file as it is THEN (or with
 *  `failWith`); down rejects at once, no frame. */
function fakeLink(): {
  client: Client
  file: ChatItem[]
  frames: () => number
  inFlight: () => number
  maxInFlight: () => number
  answered: number[]
  drop(): void
  welcome(): void
  emit(frame: MainFrame): void
  failNext(error: RpcError | null): void
} {
  const file: ChatItem[] = [answer(1)]
  const answered: number[] = []
  const listeners = new Set<(f: MainFrame) => void>()
  const pending = new Set<(e: RpcError) => void>()
  let up = true
  let frames = 0
  let inFlight = 0
  let maxInFlight = 0
  let failWith: RpcError | null = null
  const request = (command: string): Promise<unknown> => {
    if (command !== 'chat.page') return Promise.reject(new RpcError('internal', 500))
    if (!up) return Promise.reject(new RpcError('not_connected', null))
    frames += 1
    inFlight += 1
    maxInFlight = Math.max(maxInFlight, inFlight)
    const failure = failWith
    failWith = null
    return new Promise((resolve, reject) => {
      const settle = (): void => {
        inFlight -= 1
        pending.delete(onDrop)
      }
      const onDrop = (e: RpcError): void => {
        clearTimeout(timer)
        settle()
        reject(e)
      }
      pending.add(onDrop)
      const timer = setTimeout(() => {
        settle()
        if (failure !== null) {
          reject(failure)
          return
        }
        const items = file.slice(-3)
        answered.push(nOf(items[items.length - 1]?.id))
        const page: ChatPage = {
          sessionId: S1,
          items,
          earlier: file.length > 3 ? 'v1.x.1.y' : null,
          gap: false
        }
        resolve(page)
      }, LATENCY)
    })
  }
  const client = {
    request,
    send: () => up,
    onFrame: (l: (f: MainFrame) => void) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    }
  }
  return {
    client: client as unknown as Client,
    file,
    answered,
    frames: () => frames,
    inFlight: () => inFlight,
    maxInFlight: () => maxInFlight,
    drop: () => {
      up = false
      for (const reject of [...pending]) reject(new RpcError('not_connected', null))
      useConnectionStore.getState().apply({ type: 'transport', event: { kind: 'connecting' } }, 0)
    },
    welcome: () => {
      up = true
      useConnectionStore.getState().apply(
        {
          type: 'frame',
          frame: { type: 'welcome', ok: true, protocolVersion: PROTOCOL_VERSION, appVersion: 'd' }
        },
        0
      )
    },
    emit: (frame) => listeners.forEach((l) => l(frame)),
    failNext: (error) => {
      failWith = error
    }
  }
}

let unbind: () => void = () => undefined

beforeEach(() => {
  vi.useFakeTimers()
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
})
afterEach(() => {
  unbind()
  useChatStore.getState().close(KEY)
  vi.useRealTimers()
})

async function openOn(link: ReturnType<typeof fakeLink>): Promise<void> {
  unbind = bindChat(link.client)
  useChatStore.getState().open(KEY, TARGET, link.client)
  useChatStore.getState().setMode(KEY, 'chat')
  await vi.advanceTimersByTimeAsync(LATENCY + 1)
}

describe('I8b: newest pulls are single-flight', () => {
  it('pushes every 250 ms on a 300 ms link: every answer applied, the view advances, one pull in flight', async () => {
    const link = fakeLink()
    await openOn(link)
    const shown: number[] = []
    const off = useChatStore.subscribe(() => {
      const items = entry()?.items ?? []
      shown.push(nOf(items[items.length - 1]?.id))
    })
    const at: Record<number, number> = {}
    for (let t = 0; t < 3000; t += 250) {
      link.file.push(answer(link.file.length + 1))
      link.emit({ type: 'chat.changed', terminalId: 't1' })
      await vi.advanceTimersByTimeAsync(250)
      at[t] = newestShown()
    }
    expect(link.maxInFlight()).toBe(1)
    expect((at[2750] ?? 0) > (at[750] ?? 0)).toBe(true)
    await vi.advanceTimersByTimeAsync(3 * LATENCY)
    off()
    for (const n of link.answered) expect(shown).toContain(n)
    expect(newestShown()).toBe(link.file.length)
    expect(entry()).toMatchObject({ phase: 'shown', inFlight: false, dirty: false })
  })

  it('two asks during one pull cause exactly one more pull', async () => {
    const link = fakeLink()
    await openOn(link)
    const before = link.frames()
    useChatStore.getState().ask(KEY)
    useChatStore.getState().ask(KEY)
    useChatStore.getState().ask(KEY)
    expect(link.frames()).toBe(before + 1)
    await vi.advanceTimersByTimeAsync(LATENCY + 1)
    expect(link.frames()).toBe(before + 2)
    await vi.advanceTimersByTimeAsync(LATENCY * 3)
    expect(link.frames()).toBe(before + 2)
    expect(entry().inFlight).toBe(false)
  })

  it('(a) a pull in flight, an ask, not_connected, then welcome: not in flight, exactly one chat.page after', async () => {
    const link = fakeLink()
    await openOn(link)
    useChatStore.getState().ask(KEY)
    useChatStore.getState().ask(KEY) // dirty
    const before = link.frames()
    link.drop()
    await vi.advanceTimersByTimeAsync(LATENCY * 3)
    expect(entry().inFlight).toBe(false)
    expect(link.frames()).toBe(before)
    link.welcome()
    await vi.advanceTimersByTimeAsync(LATENCY * 3)
    expect(link.frames()).toBe(before + 1)
    expect(entry()).toMatchObject({ phase: 'shown', inFlight: false, dirty: false })
  })

  it('(b) rpc_timeout with no ask pending → Failed; the next chat.changed → exactly one pull', async () => {
    const link = fakeLink()
    await openOn(link)
    link.failNext(new RpcError('rpc_timeout', null))
    useChatStore.getState().ask(KEY)
    await vi.advanceTimersByTimeAsync(LATENCY * 3)
    expect(entry()).toMatchObject({ phase: 'failed', inFlight: false, dirty: false })
    const before = link.frames()
    link.emit({ type: 'chat.changed', terminalId: 't1' })
    await vi.advanceTimersByTimeAsync(LATENCY * 3)
    expect(link.frames()).toBe(before + 1)
    expect(entry().phase).toBe('shown')
  })
})
