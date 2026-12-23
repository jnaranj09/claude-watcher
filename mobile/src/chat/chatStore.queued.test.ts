// What a chat entry keeps of its newest page: the queue, and how many newest pages landed.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { chatKey, useChatStore, type ChatEntry } from './chatStore'

const KEY = chatKey({ kind: 'live', terminalId: 't1' })

let pulls: Array<{ resolve(v: unknown): void; reject(e: unknown): void }>
const client = {
  request: () => new Promise((resolve, reject) => pulls.push({ resolve, reject }))
} as unknown as Client

const page = (more: object = {}): object => ({
  sessionId: 's1',
  items: [],
  earlier: 'c1',
  gap: false,
  ...more
})
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const entry = (): ChatEntry => useChatStore.getState().entries[KEY] as ChatEntry

async function newest(answer: object): Promise<void> {
  useChatStore.getState().ask(KEY)
  pulls.at(-1)?.resolve(answer)
  await settle()
}

beforeEach(() => {
  pulls = []
  useChatStore.getState().open(KEY, { kind: 'live', terminalId: 't1' }, client)
  useChatStore.getState().setMode(KEY, 'chat')
  pulls.at(-1)?.resolve(page())
  return settle()
})

afterEach(() => useChatStore.getState().close(KEY))

describe('queued and landed', () => {
  it('the newest page sets the queue, and a page without one clears it', async () => {
    await newest(page({ queued: ['fix it'] }))
    expect(entry().queued).toEqual(['fix it'])
    await newest(page())
    expect(entry().queued).toEqual([])
  })

  it('counts every newest page that lands, also one equal to the last', async () => {
    const before = entry().landed
    await newest(page())
    await newest(page())
    expect(entry().landed).toBe(before + 2)
  })

  it('a failed pull counts nothing and keeps the queue', async () => {
    await newest(page({ queued: ['fix it'] }))
    const before = entry().landed
    useChatStore.getState().ask(KEY)
    pulls.at(-1)?.reject(new RpcError('rpc_timeout', null))
    await settle()
    expect([entry().landed, entry().queued]).toEqual([before, ['fix it']])
  })

  it('Show more leaves both', async () => {
    await newest(page({ queued: ['fix it'] }))
    const before = entry().landed
    useChatStore.getState().showMore(KEY)
    pulls.at(-1)?.resolve(page({ earlier: null }))
    await settle()
    expect([entry().landed, entry().queued]).toEqual([before, ['fix it']])
  })
})
