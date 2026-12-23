// The phone's Chat views (spec "Phone", machines M1 and M2; model ChatSync3). One entry per target,
// keyed `live:<terminalId>` or `past:<id>`, made by `open` and dropped by `close` (the screen
// leaving): a late answer for a dropped or reopened entry is dropped. View-state only: main owns
// the transcript; the phone holds one session's items at a time (`merge.ts`).
//
// Newest pulls are single-flight: an ask while one is in flight sets `dirty`. Any settle clears
// `inFlight`. After an answer: merge it, then, if `dirty`, clear it and pull once more. After a
// failure: if `dirty`, clear it and pull once more; else the view is `failed` (a failed view has
// nothing in flight and no `dirty`: `FailedIsIdle`). In Terminal mode an ask only sets `stale`;
// switching to Chat pulls once if `stale` (`FreshWhenQuiet`, ChatSync2NoStalePull).
import { create } from 'zustand'
import type { ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { RpcError, type RpcFailureCode } from '../connection/rpc'
import { loadChatPage } from './chatData'
import { dropEarlier, mergeEarlier, mergeNewest, type Held } from './merge'

export type ChatMode = 'terminal' | 'chat'

/** The entry key of a target: `live:<terminalId>` or `past:<id>`. */
export function chatKey(target: ChatTarget): string {
  return target.kind === 'live' ? `live:${target.terminalId}` : `past:${target.id}`
}

/** Why the last pull failed: a refusal or link code, or `bad_answer` (the answer did not parse). */
export type ChatFailure = RpcFailureCode | 'bad_answer'

export interface ChatEntry extends Held {
  target: ChatTarget
  /** The texts claude still held in its queue on the last newest page. */
  queued?: readonly string[]
  /** How many newest pages landed, also ones equal to the last: what a pending message counts. */
  landed: number
  mode: ChatMode
  phase: 'loading' | 'shown' | 'failed'
  earlierPhase: 'idle' | 'loading' | 'failed'
  /** An ask came while Terminal showed (or nothing was ever pulled): the switch to Chat pulls. */
  stale: boolean
  inFlight: boolean
  /** An ask came while a newest pull was in flight: one more pull when it settles. */
  dirty: boolean
  failure: ChatFailure | null
  earlierFailure: ChatFailure | null
}

interface ChatStore {
  entries: Record<string, ChatEntry>
  /** Makes the entry (Terminal mode, nothing held, `stale`); an open entry keeps its state. */
  open(key: string, target: ChatTarget, client: Pick<Client, 'request'>): void
  /** Asks for the newest page: pulls in Chat mode, else only marks the view `stale`. */
  ask(key: string): void
  setMode(key: string, mode: ChatMode): void
  /** The session left (no card for the terminal): a pending `stale` or `dirty` is dropped, so
   *  nothing more is pulled for it (M1 "left"). */
  markLeft(key: string): void
  /** `Show more`: the page before the held `earlier`. */
  showMore(key: string): void
  close(key: string): void
}

/** The client and an identity per open entry: a settle whose identity is no longer here drops. */
interface Link {
  client: Pick<Client, 'request'>
  id: object
}
const links = new Map<string, Link>()

const failureOf = (error: unknown): ChatFailure =>
  error instanceof RpcError ? error.code : 'bad_answer'

export const useChatStore = create<ChatStore>((set, get) => {
  const patch = (key: string, change: Partial<ChatEntry>): void =>
    set((s) => {
      const entry = s.entries[key]
      return entry === undefined ? s : { entries: { ...s.entries, [key]: { ...entry, ...change } } }
    })

  /** The entry `key` while it is still the one `id` was taken from; else undefined (drop). */
  const current = (key: string, id: object): ChatEntry | undefined =>
    links.get(key)?.id === id ? get().entries[key] : undefined

  function newestSettled(key: string, id: object, change: Partial<ChatEntry>): void {
    const entry = current(key, id)
    if (entry === undefined) return
    patch(key, { ...change, inFlight: false, dirty: false })
    if (entry.dirty) pullNewest(key)
  }

  function pullNewest(key: string): void {
    const entry = get().entries[key]
    const link = links.get(key)
    if (entry === undefined || link === undefined) return
    if (entry.inFlight) {
      patch(key, { dirty: true })
      return
    }
    patch(key, { inFlight: true, stale: false, phase: 'loading' })
    loadChatPage(link.client, entry.target).then(
      (page) => {
        const held = current(key, link.id)
        if (held === undefined) return
        const merged = mergeNewest(held, page)
        // A replace moves the held cursor: a Show more in flight is dropped when it settles.
        const earlierReset: Partial<ChatEntry> =
          merged.earlier === held.earlier ? {} : { earlierPhase: 'idle', earlierFailure: null }
        newestSettled(key, link.id, {
          ...merged,
          ...earlierReset,
          queued: page.queued ?? [],
          landed: held.landed + 1,
          phase: 'shown',
          failure: null
        })
      },
      (error: unknown) => {
        const held = current(key, link.id)
        // With `dirty` the failed pull is followed by another one: the view stays loading.
        const failed = held !== undefined && !held.dirty
        newestSettled(key, link.id, failed ? { phase: 'failed', failure: failureOf(error) } : {})
      }
    )
  }

  function ask(key: string): void {
    const entry = get().entries[key]
    if (entry === undefined) return
    if (entry.mode === 'terminal') patch(key, { stale: true })
    else pullNewest(key)
  }

  /** The entry while the Show more asked with `asked` still counts: same session, same held
   *  cursor (M2: once M1 replaces all, a pending earlier settle is dropped). */
  function earlierCurrent(key: string, id: object, asked: Held): ChatEntry | undefined {
    const entry = current(key, id)
    const same = entry?.sessionId === asked.sessionId && entry.earlier === asked.earlier
    return same ? entry : undefined
  }

  function earlierFailed(key: string, id: object, asked: Held, error: unknown): void {
    const entry = earlierCurrent(key, id, asked)
    if (entry === undefined) return
    if (error instanceof RpcError && error.code === 'cursor_stale') {
      // A dead cursor is never offered again; the newest page decides what is held (E3).
      patch(key, { ...dropEarlier(entry), earlierPhase: 'idle', earlierFailure: null })
      ask(key)
      return
    }
    patch(key, { earlierPhase: 'failed', earlierFailure: failureOf(error) })
  }

  return {
    entries: {},
    open: (key, target, client) => {
      const known = links.get(key)
      if (known !== undefined && get().entries[key] !== undefined) {
        links.set(key, { ...known, client })
        return
      }
      links.set(key, { client, id: {} })
      const entry: ChatEntry = {
        target,
        mode: 'terminal',
        sessionId: null,
        items: [],
        earlier: null,
        gap: false,
        landed: 0,
        phase: 'loading',
        earlierPhase: 'idle',
        stale: true,
        inFlight: false,
        dirty: false,
        failure: null,
        earlierFailure: null
      }
      set((s) => ({ entries: { ...s.entries, [key]: entry } }))
    },
    ask,
    setMode: (key, mode) => {
      const entry = get().entries[key]
      if (entry === undefined || entry.mode === mode) return
      patch(key, { mode })
      if (mode === 'chat' && entry.stale) pullNewest(key)
    },
    markLeft: (key) => patch(key, { stale: false, dirty: false }),
    showMore: (key) => {
      const entry = get().entries[key]
      const link = links.get(key)
      const cursor = entry?.earlier ?? null
      if (entry === undefined || link === undefined || cursor === null) return
      if (entry.earlierPhase === 'loading') return
      patch(key, { earlierPhase: 'loading', earlierFailure: null })
      loadChatPage(link.client, entry.target, cursor).then(
        (page) => {
          const held = earlierCurrent(key, link.id, entry)
          if (held === undefined) return
          patch(key, { ...mergeEarlier(held, page, cursor), earlierPhase: 'idle' })
        },
        (error: unknown) => earlierFailed(key, link.id, entry, error)
      )
    },
    close: (key) => {
      links.delete(key)
      set((s) => {
        if (!(key in s.entries)) return s
        const rest = { ...s.entries }
        delete rest[key]
        return { entries: rest }
      })
    }
  }
})
